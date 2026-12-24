---
title: Built for bad connections
description: "Resumable fetches, pages that shrink with the link, an encrypted send queue and a local score: how the Barking client survives a dropped connection."
date: 2026-12-10T10:00:00+01:00
updated: 2026-12-24
translationKey: bad-connections
tags: [barking, networking, reliability]
barking: true
draft: false
cta: Start a sync, cut the network halfway (or kill the process), start it again, and tell us on GitHub if anything was lost or fetched twice.
---
## Assume the link will drop

Everyone has watched a messenger spin on a train between two tunnels, on a saturated 2G cell, or behind a hotel Wi-Fi that lets one request in three through. Most clients treat that as an edge case: they retry the whole request and hope.

The Barking client treats it as the normal case. It saves its progress after every response, sizes its pages to the throughput it measures, keeps every outgoing message in an encrypted queue until a receipt comes back, and lowers a node's score only when that node is proven at fault. A connection cut in the middle of a sync loses nothing, and the next sync starts where the last one stopped.

Today the only network transport Barking ships is the internet, through relays that speak QUIC. Bluetooth LE, Wi-Fi and LoRa links are planned, not shipped. Everything below lives in the client, in the crate `barking-net` and in the Rust core, and serves the command line and the iOS app alike.

Each number in this article is a named constant in the code. Everything was checked against Barking [v0.12.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.12.0) (commit `bfa927a`), and each link points to that tag.

## Messages wait on the device: the persistent queue

When you send a message, the core seals the packet and [writes it to the `outbox` table](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-core/src/core/send.rs#L469-L476) of the device's database, in the same transaction that records the message. That database is encrypted with SQLCipher. Nothing goes on the network yet: the network client reads the queue at the next sync.

The packet stays in the queue until its receipt comes back, or until it expires: [7 days](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/lib.rs#L28) by default, with a day of grace for a packet already on the network. A crash, a reboot or a phone that dies on the platform does not empty the queue. Time does: a message that no relay could take within those 7 days expires, and you have to send it again.

A sync deposits in a [fixed order](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L145-L150): receipts first, because they are small and need no proof of work; then the first copy of each message no node has accepted yet; then resends; then extra copies. On a short window, what matters most leaves first.

A node is not asked again too soon. The [delays](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L19-L27) are:

- **24 hours** after a node accepted the packet, or refused it for good;
- **10 minutes** after `NodeFull` or `MailboxFull`, since room may come back;
- **1 hour** after a receipt that arrived before its packet.

## Deposit once, copy later

<figure>
{% diagram "deposit-lifecycle" %}
<figcaption>One message, from the queue to its receipt. With the first copy, it no longer depends on your device alone; the others make it harder to lose.</figcaption>
</figure>

A message goes first to **one** node: the best-ranked of the nodes responsible for its mailbox. Once that node accepts it, the message no longer depends on your device alone, because responsible nodes copy each mailbox between themselves, as [A messenger without a central server](/en/blog/no-central-server/) explains.

The client then adds copies on other responsible nodes, up to [3 in all](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L19), placed last in the deposit order. If the sync runs short of time or of proof-of-work budget, they wait for the next one: messages wait, receipts still go.

If no receipt has come back [6 hours](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L21) after the first acceptance, the message is deposited again on responsible nodes that do not hold it yet. Receipts, and how they erase every copy, are the subject of [Delivered once, deleted everywhere](/en/blog/delivered-once-deleted-everywhere/).

## Fetches that resume

To fetch, the client groups its mailboxes by their best responsible node and asks for them [64 at a time](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-node/src/rules.rs#L44) at most. A node answers in pages, each with a cursor that marks where the next page starts. The node never reuses a cursor.

The client keeps the position it reached **for each node and each mailbox**. Positions, along with the deposit ledger and the node scores, make up the network state, which is [saved after each response](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L1-L2) in the same encrypted database, under the key [`net`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L22). Nothing goes to disk in clear.

A cut connection therefore costs one page at most. The next sync asks each node to start from the saved position, not from the start of the mailbox.

Three rules keep that position honest:

- **A page is taken whole or not at all.** A page cut halfway is dropped and asked again, so a position never points into the middle of a page.
- **A rate limit is not a failure.** A `RateLimited` answer after some pages gives a [partial fetch](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L1162-L1163): the pages taken are kept, and the rest waits.
- **A fetch is done only when it is complete.** The day of the last complete fetch moves forward ([`mark_polled`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L65)) only when every conversation mailbox was fetched in full. Otherwise the CLI says so: "Poll not recorded: some mailboxes were not fetched in full".

## Pages that shrink and grow

<figure>
{% diagram "adaptive-pages" %}
<figcaption>The page size a client keeps for one node, sync after sync. A reset stops at 64 KiB; only a slow timeout goes below.</figcaption>
</figure>

A page is asked at [1 MiB, then 256 KiB, 64 KiB and 16 KiB](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L68-L71): when a page is cut or too slow, the same page is asked again, one size smaller.

Each page has its own timeout: [20 seconds plus the time to receive it at 16 KiB/s](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L90-L104), at most 70 seconds. That gives 21 s for a 16 KiB page and 70 s for 1 MiB. The node has a matching rule on its side: it cuts a response the client does not read within [10 s plus the time at 32 KiB/s](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-node/src/server.rs#L774-L780), at most 60 s. The client's limit is the longer of the two on purpose, so that on a link too slow for the page, the node is the one to cut it.

The size reached with each node is kept from one sync to the next. Two kinds of failure are treated differently:

- **An instant reset** (a stream reset, truncated or garbage bytes) proves nothing about the link: a node can cause one for free. After a reset, the size kept for the next sync [never goes below 64 KiB](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L76-L80).
- **A timeout at a measured throughput too low for the page** is the only thing that brings the kept size below that floor, down to 16 KiB.

At the end of each sync, the kept size [doubles](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L392-L401), up to 1 MiB, for every node where no slow timeout confirmed it. Within a sync, full pages that arrive fast grow it one step.

Last rule: a page is [never asked bigger than the time left allows](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L34-L36). The client asks for a page that fits twice in what remains of the call, so a short call on a slow link still makes progress. Each call has its own bounds: [10,000 items, 64 MiB](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L64-L67), [1,000 pages and 2 minutes](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L277-L280).

## Bad network or bad node?

A client that blames every timeout on the node ends up avoiding good nodes every time it rides a train. A client that blames nothing keeps depositing on a node that throws messages away. Barking keeps a reliability score for each node, on the device only. It [never leaves the device](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L1-L5).

Every node starts at 0.5. These events move it ([`score.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L12-L25)):

| Event | Effect |
|---|---|
| A message the node had accepted is gone, with neither receipt nor expiry to explain it | −0.3 |
| Connection failure or timeout, **if another node answered** in the same sync | −0.1 |
| Connection failure or timeout while no node answered | none |
| A message the node had accepted is still there | +0.05 |
| A request succeeded | +0.02 |
| `RateLimited`, `NodeFull`, `MailboxFull` | none |

The rule in bold is the important one. If no node answers, the client's own connection is at fault, and [no score goes down](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L90-L104). A node that refuses because it is busy or full is behaving correctly and loses nothing either.

Below 0.2, a node is [avoided for 7 days](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/lib.rs#L39). Its score is kept, then climbs back by 0.05 a day towards 0.5.

Checking for losses costs no extra request. A sender already fetches the mailboxes of its messages that await a receipt, so it sees whether the nodes that accepted them still have them. Two checks catch a node that answers but keeps nothing: each mailbox fetched in full is read again from another responsible node, and a mailbox that holds an accepted message is read again from its start, each [at most every 6 hours](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L246-L253) per node and mailbox. A lost message is [deposited again at once](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L255), on another node.

The score is not a shield. A faulty node is caught only after a loss is seen. What limits the damage is the number of copies, the copies nodes make between themselves, and the resends.

## When the network is simply gone

Sometimes the problem is not one node: there is no network at all. The client tells the two apart. If no node has answered yet in this sync and [3 connections in a row](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L254-L256) fail, it tries one more: a node added by hand or built into the client, not tried yet. If that one fails too, the sync ends, and the CLI [prints](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-cli/src/main.rs#L664-L666):

```text
network unreachable, nothing is lost
```

“Nothing is lost” is true of that sync only: no score goes down, the fetch day does not move, and the queue is untouched. The messages in it still expire after their 7 days. The nodes that failed are ranked last for [24 hours](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L23-L25), so the next sync tries other nodes first.

## Spending three minutes well

<figure>
{% diagram "sync-timeline" %}
<figcaption>The order of a full sync. The caps are the code's; the widths are not to scale.</figcaption>
</figure>

A full sync lasts [3 minutes at most](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L209). It spends them [in this order](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L1-L65):

1. **View of the network**, only when fewer than 3 nodes are reachable.
2. **Conversation fetch**, [90 seconds at most](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L222) for all responsible nodes together.
3. **Deposits**: receipts, then first copies, then the rest. The proof-of-work budget is [2^28 attempts](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L218-L220), about 1,000 deposits at 18 bits.
4. **Introduction fetch**, [45 seconds and 8 MiB at most](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L223-L228), because anyone who has your contact card can fill those mailboxes.
5. **Upkeep**, with whatever time is left: new nodes for the view, wake-up subscriptions, node reports.

Your conversations come before strangers, and your messages leave before the client tidies its view of the network. On iOS, the notification extension runs a quick sync of [25 seconds and 2 MiB](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L210-L217), described in [Push notifications without telling Apple who you talk to](/en/blog/push-without-apple/).

These rules have tests that run against real local nodes. [`slow_network_puts_first_copy_before_maintenance`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/tests/network.rs#L668) slows every response down and checks that the conversation fetch and the first copy get through before upkeep. [`cut_mid_sync_resumes`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/tests/network.rs#L556) has Alice send 70 messages of 3 KB, more than one 1 MiB page, and stops every node while Bob is fetching them. Bob's next sync starts from the saved positions and receives each message exactly once. Run at v0.12.0 on an Apple M4:

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
cargo test -p barking-net --test network -- cut_mid_sync_resumes \
  slow_network_puts_first_copy_before_maintenance slow_link_backlog_and_intro_progress
```

</div>

```text
running 3 tests
test cut_mid_sync_resumes has been running for over 60 seconds
test slow_link_backlog_and_intro_progress has been running for over 60 seconds
test slow_network_puts_first_copy_before_maintenance has been running for over 60 seconds
test cut_mid_sync_resumes ... ok
test slow_link_backlog_and_intro_progress ... ok
test slow_network_puts_first_copy_before_maintenance ... ok

test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 9 filtered out; finished in 172.79s
```

## Not yet

<div class="status-list is-planned">

- **Mesh transports.** Bluetooth LE, Wi-Fi and LoRa, and the scheduler that would choose between them, are on the [roadmap](https://github.com/NaKoCorp/Barking/blob/v0.12.0/README.md#L155). The core can already [split a packet into frames](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/fragment.rs#L1-L5), each checked with a BLAKE3 hash, and put them back together, but no shipped transport uses it.
- **NAT traversal.** There is none on the node side: a relay must be reachable at a public address.
- **Automatic sync in the CLI.** [Synchronization is manual for now](https://github.com/NaKoCorp/Barking/blob/v0.12.0/README.md#L91): you run `barking sync`.

</div>

Barking is a prototype, and it has not been audited. If you want to break the resume, you need two CLI profiles and a relay: [Run a Barking relay](/en/blog/run-a-barking-relay/) sets one up. Start a `barking sync`, cut the network or kill the process halfway through, start it again, and check that nothing was lost and nothing was fetched twice. The exact order of a sync is in [`sync.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs). Anything that does not match this article goes in an [issue](https://github.com/NaKoCorp/Barking/issues).
