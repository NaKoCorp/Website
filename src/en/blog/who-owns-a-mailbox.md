---
title: Who owns a mailbox?
description: "A third party could fill the 4 push subscription slots of a Barking intro mailbox. How v0.2.0 fixed it, what it cost, and what is still open."
date: 2026-12-13T10:00:00+01:00
translationKey: who-owns-a-mailbox
tags: [barking, security, postmortem, protocol]
barking: true
draft: false
cta: Found a weakness? Report it privately from the Security tab of the repository, as SECURITY.md describes. If you run a node, run v0.12.0 or later.
---
## A slot anyone could take

A node keeps at most four push subscriptions per mailbox. The rule is there to stop abuse. Until v0.2.0, it also let anyone who held your contact card take all four slots of your introduction mailbox on a node. After that, your own iPhone asked to subscribe and got `MailboxFull`.

This is the post-mortem of that weakness: what was wrong, why the obvious fix did not work, what Barking does now, and what is still open.

<figure>
{% diagram "timeline" %}
<figcaption>From the report to the fix in one day, then the privacy cost paid back three weeks later.</figcaption>
</figure>

The facts first:

- **Reported** on 2026-11-15, by an automated review run with OpenAI's Daybreak tool and the GPT Sol 5.1 model. It was not an audit. Barking has not been audited.
- **Fixed** by [PR #59](https://github.com/NaKoCorp/Barking/pull/59), merged on 2026-11-16, and released the same day in [v0.2.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.2.0).
- **Disclosed** in the advisory [GHSA-5f58-6hv4-6wh6](https://github.com/NaKoCorp/Barking/security/advisories/GHSA-5f58-6hv4-6wh6), published on 2026-11-18, severity medium, affected versions below 0.2.0. No CVE was assigned.

The real impact was narrow. Nobody could read a message, and nobody could pass for you. What you could lose was the push wake-up for **first-contact messages**, on the nodes where your slots were taken, for up to [8 days](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-node/src/wake/mod.rs#L24-L26), renewable. The messages still arrived when you opened the app or when iOS ran a background refresh. They just arrived late.

The fix is described as it shipped in v0.2.0 (commit `379cbec`). The rest of the article, and every test it cites, was checked against [v0.13.1](https://github.com/NaKoCorp/Barking/releases/tag/v0.13.1) (commit `cddc5e7`).

## Intro mailboxes, and why they are public

When a stranger writes to you for the first time, there is no session between you yet. The message goes to your device's **introduction mailbox**, which changes every day, as [Hiding who talks to whom](/en/blog/hiding-who-talks-to-whom/) explains. The sender computes it from your contact card and the date. It has to: that is how a first message finds you without a directory.

To wake an iPhone, the app subscribes with three of the nodes that keep each of its mailboxes, as [Push notifications without telling Apple who you talk to](/en/blog/push-without-apple/) describes. A node stores the subscription and asks the push relay to wake the device when a message lands. To keep that cheap, a node takes at most [4 subscriptions](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-node/src/wake/mod.rs#L24) per mailbox and per kind, each with a proof of work.

Session mailboxes are a different case. Only the two contacts know them. A contact who filled one would only block the notifications of their own messages, which they can already stop by not writing. The introduction mailbox is the exposed one: anyone with the card can compute it, and the card is meant to be shared.

## The weakness

With a contact card in hand, a third party could compute your introduction mailbox for a given day, then send four subscriptions for it to a node, each with a valid proof of work. The node accepted them: the mailbox had free slots. When your iPhone came to subscribe, the node answered `MailboxFull`.

Nothing in the protocol said who had the right to hold a slot. The report filed it as a missing authorization check (CWE-862). The push design had accepted the risk up to then, as a known limit: filling slots costs proofs of work, and the messages still arrive by fetching. The report was right that a known limit is still a weakness when the owner has no way to get the slot back.

## Why a signature alone was not enough

The first idea is to let the owner sign the subscription. The node checks the signature, and a signed request wins over the unsigned ones.

That does not work with the derivation Barking used. In [v0.1.0](https://github.com/NaKoCorp/Barking/blob/v0.1.0/crates/barking-core/src/mailbox.rs#L35-L41), the introduction mailbox was derived from the device's key-agreement key `dh` alone, an X25519 key that cannot sign. So the signing key in the proof had nothing to do with the mailbox. A third party could take your `dh` from the card, add **their own** Ed25519 key, sign with it, and present a proof the node would accept: right mailbox, valid signature.

Three approaches were weighed:

1. **Bind the signing key into the mailbox.** The mailbox is computed from both keys, so only the holder of the signing key can prove it. Kept.
2. **Sign with the `dh` key**, through XEdDSA. Set aside: one more delicate primitive to audit, for a problem the first approach solves.
3. **Evict the oldest subscription when the box is full**, no proof needed. Set aside: a third party could then push the owner out, which is worse than before.

## The fix: bind the key, prove on refusal

<figure>
{% diagram "before-after" %}
<figcaption>Before v0.2.0, nothing tied a slot to its owner. From v0.2.0, the owner proves the mailbox is theirs and takes back the oldest unproved slot.</figcaption>
</figure>

**A new derivation.** From v0.2.0 the introduction mailbox is [`BLAKE3 derive_key("barking/v1/intro-mailbox", sig ‖ dh ‖ day)`](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-packet/src/lib.rs#L87-L113), cut to 16 bytes, where `sig` is the device's Ed25519 key. It lives in one place, the `barking-packet` crate, so the client and the node compute it with the same code.

**A new request.** `SubscribeOwned { sub, pow, owner }` carries an [`OwnerProof`](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/push.rs#L198-L210) with `sig`, `dh`, `day` and an Ed25519 signature. The signed message is derived from the hash of the whole subscription and the day, under its own context, `barking/v1/subscribe-owner`. The signature therefore covers the mailbox, the relay, the sealed token, the cancel hash, the expiry and the kind. The device key never signs bytes chosen by the caller: the core derives the message itself.

**The node's checks**, [in this order](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/src/wake/mod.rs#L75-L117): a proof is only accepted on a message subscription; its day must fall between yesterday and today plus the expiry window; the node recomputes the mailbox from the proof's keys and day; then it checks the signature with `verify_strict`. Any failure is `Malformed`.

**The slot rule.** A proved row is marked `owned` in the node's database (schema 5, migrated from 4). Then:

<table>
<caption>What a node does with a subscription to an intro mailbox</caption>
<thead>
<tr><th scope="col">Request</th><th scope="col">Mailbox not full</th><th scope="col">Mailbox full</th></tr>
</thead>
<tbody>
<tr><th scope="row">Unproved</th><td>Takes a free slot (<code>NodeFull</code> if the node is at its global cap)</td><td>Refused with <code>MailboxFull</code>. Never replaces a proved row</td></tr>
<tr><th scope="row">Proved</th><td>Takes a free slot (<code>NodeFull</code> if the node is at its global cap)</td><td>Takes the slot of the oldest unproved row, else of the oldest proved one. No <code>NodeFull</code> check: the total does not grow</td></tr>
</tbody>
</table>

The whole rule is [one `ORDER BY owned, rowid`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/src/wake/mod.rs#L182-L192): unproved rows sort first, oldest first.

**When the client proves.** Not by default. The client [sends a proof only after `MailboxFull`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-net/src/sync.rs#L1988-L2004) on its own introduction mailbox, once per node and per sync, and only to a node that understands the request. A healthy mailbox never shows a proof to anyone.

## Rolling it out: protocol 3 and a clean cut

A new request and a new derivation are a protocol change. v0.2.0 raised [`PROTOCOL_VERSION` to 3](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/lib.rs#L21) and kept [`MIN_PROTOCOL_VERSION` at 2](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/client.rs#L55). Nodes and the push relay still served version 2 peers, because nodes reuse the client stack to talk to each other. Without that, the DHT would have split in two during the upgrade.

Clients got a clean cut. A v0.1.0 client and an updated one computed different introduction mailboxes for the same card, so they could no longer reach each other for a **first** contact. Sessions already established did not change: they use session mailboxes.

For node operators, the action was simple: run v0.2.0 or later. Today that is moot, since every release from v0.12.0 on refuses peers older than its own protocol.

## What it cost, and how v0.12.0 paid it back

The v0.2.0 proof had a price, written in the PR as a known limit. A node that received it learned the device's `(sig, dh)` pair. With those two keys it could compute the device's introduction mailbox for **every** day, and link one day to the next. The client limited the leak by proving only after a refusal, and only to the node that refused. But the node chooses when to refuse.

<figure>
{% diagram "what-the-node-sees" %}
<figcaption>The same proof, two versions. In v0.2.0 it carried the device's long-term keys. From v0.12.0 it carries only the key blinded for that day.</figcaption>
</figure>

v0.12.0 removed that price, as part of the post-quantum hardening ([PR #121](https://github.com/NaKoCorp/Barking/pull/121)). The introduction mailbox now comes from the device's signing key **blinded for each day**, as Tor v3 does for onion service addresses:

- the blinding factor is `h_d = SHA-512("barking/v2/intro-blind" ‖ A ‖ day)`, reduced modulo the group order, and the day's key is `A_d = h_d · A`, where `A` is the device's Ed25519 key;
- the mailbox is [`BLAKE3 derive_key("barking/v2/intro-mailbox", A_d ‖ day)`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/lib.rs#L95-L145), cut to 16 bytes. `dh` no longer enters;
- the proof is [`OwnerProof { day, blinded, sig }`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/push.rs#L301-L312), signed with the blinded secret `a_d = h_d · a`.

The node checks the signature under `A_d`, and that the mailbox matches `A_d` and the day. It never sees `A` or `dh`, so it cannot compute the mailbox of another day. A signature made with the long-term key is refused (`verify_owner_rejects_long_term_signature`). Senders compute `A_d` from the card, so nothing changed for them.

One limit stays, and it is the same as before the fix: a node that already holds your card can compute all your introduction mailboxes, like any sender.

## What is still open

<div class="status-list is-limit">

- **`NodeFull` wins over a proof.** A node at its global cap (`max_subscriptions`, [1,000,000 by default](https://github.com/NaKoCorp/Barking/blob/v0.13.1/docs/deploy/barking-node.toml#L95-L108)) refuses a new subscription even with a proof, when its mailbox still has free slots. Only a full mailbox is reclaimed. Filling a whole node is a volume attack, out of scope in `SECURITY.md`.
- **A dishonest node can replay proved requests.** A node that answers `MailboxFull` can collect several proved requests for the same day and replay them to an honest node. Usually that changes nothing: they are the owner's own subscriptions. If the APNs token or the relay changed in between, the replayed rows are stale and can displace the current ones until they expire.
- **The report's second finding is not covered here.** A replayed sealed token can trigger a spurious alert. PR #59 left it aside: the clean fix needs Apple's notification filtering entitlement.

</div>

## What we changed in how we work

Only what can be checked in the repository:

- **An end-to-end test over QUIC**, [`third_party_cannot_lock_intro_mailbox`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/tests/wake.rs#L335): an attacker fills the mailbox, the owner reclaims a slot, and the owner's relay receives the wake-up.
- **Unit tests for every edge** of the slot rule and the proof: the eviction order, a proved row that an unproved one cannot replace, the day window at both ends, proofs bound to the subscription's content, foreign keys refused.
- **The limits are written down**, in the comments of [`barking-node.toml`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/docs/deploy/barking-node.toml#L95-L108) and in the "Network and app hardening" section of [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/SECURITY.md).
- **The advisory is public**, even for a medium issue in a prototype with no public network yet.

At v0.13.1, on an Apple M4, the end-to-end test and the 17 unit tests around the slots and the proof pass:

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
cargo test -p barking-node --test wake third_party_cannot_lock_intro_mailbox
cargo test -p barking-node --lib owned_
cargo test -p barking-proto --lib verify_owner
```

</div>

```text
test third_party_cannot_lock_intro_mailbox ... ok
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 10 filtered out; finished in 1.17s

test result: ok. 11 passed; 0 failed; 0 ignored; 0 measured; 242 filtered out; finished in 0.03s

test result: ok. 6 passed; 0 failed; 0 ignored; 0 measured; 118 filtered out; finished in 0.00s
```

An automated review found this one. It did not replace the audit Barking still needs ([issue #19](https://github.com/NaKoCorp/Barking/issues/19)), and a human still had to choose between three fixes and notice what the chosen one cost. If you see something it missed, the private channel is in [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/SECURITY.md).
