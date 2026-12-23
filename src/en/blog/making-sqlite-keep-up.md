---
title: Making SQLite keep up
description: "A Barking relay was capped by one fsync per deposit. Group commit with a single writer thread multiplied durable writes by 9.2, with synchronous=FULL."
date: 2026-12-23T10:00:00+01:00
translationKey: sqlite-keep-up
tags: [barking, rust, sqlite, performance]
barking: true
draft: false
cta: Run the bench on your own disk and post the result in a GitHub discussion, with the machine and the file system. Then run a relay.
---
## One fsync per deposit

A Barking relay keeps encrypted packets until their recipient fetches them, as [No central server](/en/blog/no-central-server/) explains. Every deposit is a write to a SQLite file, and every acknowledgement is another one.

Until November, each of those writes was its own transaction, on one connection behind a `Mutex`. Measured on Linux (ext4, a real `fsync`), with one commit per deposit, a relay took about **1,800 deposits per second**. The processor was not the limit: checking a deposit costs on the order of a microsecond (an estimate, not a bench). The relay spent its time waiting for the disk to confirm each commit.

The fix did not change the database. It changed how many commits there are. Grouping the operations that are already waiting into one commit multiplied durable writes by **9.2** under load, on the same Linux disk, without giving anything up on durability.

This article describes the code as it is in [v0.17.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.17.0) (commit `fee9890`), released on 2026-12-18.

## What we refused to trade

The cheap way out was on the table, and it was refused:

- **`synchronous=NORMAL` stays off.** In WAL mode, `NORMAL` skips the `fsync` at each commit and only syncs at checkpoints. A commit can then vanish after a power cut. For a relay, that means answering `Ok` for a packet it then loses, while the sender believes a copy is safe. `synchronous=FULL` stays, and [a test](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L1319-L1325) checks it.
- **An `Ok` is never sent before the commit that holds it.**
- **No new engine.** RocksDB, LMDB or Postgres would not remove the cost of making a write durable. The ceiling came from the number of commits, not from SQLite.
- **No change to the protocol or the schema,** and no new configuration key: the queue size that matters, `max_db_jobs`, already existed.

## One writer, many operations per commit

A dedicated thread, named [`barking-db-writer`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L48-L68), owns the write connection. It is a `std::thread`, not a `spawn_blocking` task: it lives as long as the node and never shares its connection. Operations reach it through a `std::sync::mpsc` channel, each with a one-shot channel for its result.

The loop is short. Trimmed of its logging, [`writer_loop`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L124-L171) reads:

```rust
while let Ok(first) = jobs.recv() {
    let mut done = Vec::new();
    let mut open = false;
    let mut taken = 0;
    let mut next = Some(first);
    while let Some(job) = next.take() {
        taken += 1;
        if !open {
            open = store.conn().execute_batch("BEGIN IMMEDIATE").is_ok();
        }
        if open {
            run_job(&mut store, &policy, job, &mut done);
            if store.conn().is_autocommit() {
                done.clear(); // SQLite rolled the whole transaction back
                open = false;
            }
        }
        if taken < max_batch {
            next = jobs.try_recv().ok();
        }
    }
    if open && store.conn().execute_batch("COMMIT").is_ok() {
        done.into_iter().for_each(|d| d()); // results, only now
    }
}
```

`recv()` blocks until there is work. Then `BEGIN IMMEDIATE`, the first operation, and `try_recv()` for every operation **already waiting**, up to [`MAX_BATCH`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L31-L32) = 256. Then one `COMMIT`, one `fsync`, and the results go back.

<figure>
{% diagram "before-after-commits" %}
<figcaption>Before, every deposit paid for its own fsync. After, the deposits that arrive while the disk is busy share the next one.</figcaption>
</figure>

There is no timer and no artificial wait. Under low load, a batch holds a single operation and the latency is what it was. Under load, the operations that arrived during the previous `fsync` form the next batch. The batch grows exactly when the disk is the bottleneck, and only then.

`MAX_BATCH` is a ceiling, not the usual size. The server lets at most [`max_db_jobs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L5-L16) operations be in progress or waiting, 64 by default, with smaller shares per address group (`max_db_jobs / 16`) and per prefix (`max_db_jobs / 8`). Beyond that, a client gets `RateLimited`. So in practice the queue bounds a batch, not `MAX_BATCH`.

## When one operation fails

A batch mixes the work of strangers. One bad operation must not take the others down with it, so each one runs in its own savepoint, in [`run_job`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L173-L192):

<figure>
{% diagram "savepoints" %}
<figcaption>Four operations in one transaction. Only a storage error or a panic is undone, and only for the operation that caused it.</figcaption>
</figure>

- `SAVEPOINT job`, then the operation, inside `catch_unwind`.
- **Success:** `RELEASE job`. The result waits for the commit.
- **Storage error:** `ROLLBACK TO job; RELEASE job`. Nothing of it was written, so its error goes back at once.
- **Panic:** undone the same way, and dropped. The caller sees `Failed`.
- **A refusal is not a failure.** A deposit refused by a rule (over quota, expired, a bad proof of work) is a valid answer. It keeps its savepoint, and its refusal is sent after the commit, like any result.

Two cases fail the whole batch. If SQLite rolls back the entire transaction on its own, after `SQLITE_FULL` or an I/O error, the connection is back in autocommit mode: `is_autocommit()` sees it, no operation already run in that batch gets a result, and the writer opens a new transaction for the ones that follow. If `COMMIT` fails, the writer runs `ROLLBACK` and the whole batch answers `Failed`. Either way, nobody receives an `Ok` for a write that is not on disk.

One more change made this possible. The rules that used to open their own transaction (`rules::deposit`, `wake::subscribe`, the purge) now open savepoints. A savepoint works the same alone, in a test, and nested in the writer's batch.

## Readers that never wait for the writer

<figure>
{% diagram "writer-readers" %}
<figcaption>Writes queue for the one writer thread. Pure reads go to four read-only connections on the same file.</figcaption>
</figure>

WAL mode lets readers read while one writer writes, so a fetch has no reason to queue behind deposits. The node opens [`READERS`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L107-L110) = 4 extra connections with `query_only=ON`, each behind its own `Mutex`, used from `spawn_blocking`. [`with_reader`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L925-L957) sends them the pure reads of peers: `Fetch`, `FindValue`, and, added since, the reads of slots and attachment chunks. They still take a slot of the same bounded queue, so reads cannot flood the node either.

A reader only sees committed data. Since `Ok` is sent only after the commit, a client that fetches right after its deposit, or after its ack, sees its effect. A database in memory, as in the unit tests, has no readers: `with_reader` goes through the writer.

## Purging without freezing

Packets expire. The node used to delete every expired row in one transaction, which after a burst could hold the database for seconds while deposits waited.

Now [`purge_rows`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L1270-L1292) deletes at most [`PURGE_BATCH`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L102-L104) = 2,000 rows per table and per batch, at startup and every 60 seconds. Each batch is one operation among others in the writer's queue, so deposits slip in between two batches.

## The pragmas

Set when the connections open, in [`store.rs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L292-L333):

| Pragma | Writer | Each reader | Why |
|---|---|---|---|
| `journal_mode` | `WAL` | the file's | Readers read while the writer writes |
| `synchronous` | `FULL` | | A confirmed deposit survives a power cut |
| `secure_delete` | `ON` | | Deleted packets are overwritten; a batch now shares the cost |
| `cache_size` | 64 MiB | 16 MiB | SQLite's default, 2 MiB, is small for a database of several GiB |
| `mmap_size` | 256 MiB | 256 MiB | Reads through the system's page cache, not process memory |
| `journal_size_limit` | 64 MiB | | The WAL file shrinks back after a checkpoint |
| `busy_timeout` | 5 s | 5 s | Waits for a lock held by another process, such as `status` |
| `query_only` | | `ON` | A reader refuses any write |

At most, the page caches add 64 + 4 × 16 = **128 MiB** to the process. The node's database is plain SQLite (rusqlite's `bundled` feature), not SQLCipher like the clients': the packets it holds are already end-to-end encrypted.

## The numbers, and how to get yours

The bench is [`bench_group_commit`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer/tests.rs#L312-L356): 64 concurrent tasks deposit 20,000 packets of tier M through a writer on a real file, once with `max_batch` = 1 (the old behaviour, one commit per deposit) and once with 256. It counts deposits per second and commits.

| Machine and file system | `fsync` | Date, code | `max_batch` = 1 | `max_batch` = 256 | Commits | Ratio |
|---|---|---|---|---|---|---|
| Linux container (`barking-checks:alpine`), ext4 of the Docker VM | real | 2026-11-03, first group commit | 1,804/s | 16,594/s | 20,000 → 315 | **×9.2** |
| Linux container (OrbStack VM on an Apple M4), btrfs | real | 2026-12-23, v0.17.0 | 1,639/s | 14,319/s | 20,000 → 315 | ×8.7 |
| macOS on an Apple M4, APFS | no drive cache flush | 2026-11-03, first group commit | 12,688/s | 36,654/s | 20,000 → 315 | ×2.9 |
| macOS on an Apple M4, APFS | no drive cache flush | 2026-12-23, v0.17.0 | 9,312/s | 28,883/s | 20,000 → 316 | ×3.1 |

The goal written before the work was ×10. The Linux measurement gives ×9.2: close, not reached. Run again on 2026-12-23 at v0.17.0, in another Linux VM on another file system, it gives ×8.7. Same order, different disk: compare a ratio with others only on the same machine.

macOS gains less because its `fsync` does not ask the drive to empty its cache. That needs `F_FULLFSYNC`, which SQLite only uses with `PRAGMA fullfsync`, and the node does not set it. A commit there is already cheap, so there is less to share. Linux is where a commit costs a real flush, and where grouping pays.

Twenty thousand deposits in about 315 commits is about 63 per batch: nearly all 64 tasks have a deposit waiting each time a commit ends. That is `max_db_jobs` at work, not `MAX_BATCH`.

To run it on your disk, from a clone of [Barking](https://github.com/NaKoCorp/Barking) at v0.17.0. `BARKING_BENCH_DIR` puts the database on the disk you want to measure:

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
BARKING_BENCH_DIR=/path/on/the/disk/to/test \
  cargo test --release -p barking-node bench_group_commit -- --ignored --nocapture
```

</div>

On 2026-12-23, first in the Linux VM, then on macOS on the same Apple M4:

```text
max_batch   1: 20000 deposits in 12.20 s = 1639/s, 20000 commits
max_batch 256: 20000 deposits in 1.40 s = 14319/s, 315 commits
test writer::tests::bench_group_commit ... ok

max_batch   1: 20000 deposits in 2.15 s = 9312/s, 20000 commits
max_batch 256: 20000 deposits in 0.69 s = 28883/s, 316 commits
test writer::tests::bench_group_commit ... ok
```

## What this does not fix

<div class="status-list is-limit">

- **A bench is not a relay.** These are concurrent deposits into one file, with no network, no fetches, no replication and no per-prefix quotas. The real load of a relay has not been measured end to end.
- **The disk still sets the pace.** Group commit shares each `fsync`; it does not make one faster. A slow disk gives a slow relay, only less slow under load.
- **On macOS, the power-cut guarantee is the system's.** Without `fullfsync`, a commit that `fsync` confirmed may still sit in the drive's cache.
- **The relay still sees who connects.** Barking is a prototype, not externally audited, and relays can observe client IP addresses, as the [README](https://github.com/NaKoCorp/Barking/blob/v0.17.0/README.md) says. This article is about what a relay writes to disk, not what it sees on the network.
- **The public relay network is in beta.** Its first nodes are up, on the [network map](/en/network/).

</div>

If your disk gives other numbers, they are worth publishing: the machine, the file system and whether `fsync` reaches the drive matter more than the code. Then, if you have a machine to spare, [run a Barking relay](/en/blog/run-a-barking-relay/) with the files of [`docs/deploy`](https://github.com/NaKoCorp/Barking/tree/v0.17.0/docs/deploy).
