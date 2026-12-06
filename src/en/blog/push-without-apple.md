---
title: Push notifications without telling Apple who you talk to
description: "How Barking wakes an iPhone through APNs while the push relay never learns the mailbox or the sender, and Apple sees only a Barking push."
date: 2026-12-01T10:00:00+01:00
translationKey: push-without-apple
tags: [barking, ios, privacy, push]
barking: true
draft: false
cta: Run a node that accepts wake-ups, or read the sealed token format and tell us where it breaks.
updated: 2026-12-06
release:
  version: "0.12.0"
  changes:
    - "**The wake-up token** is now sealed to the relay's hybrid X25519 + ML-KEM-768 key, under the context `barking/v3/push-seal`. Its clear header is 1,122 bytes, not 34, and a sealed token can reach 1,344 bytes, not 256. The token diagram shows the earlier format ([`push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/push.rs#L1-L43))."
    - "**A `Wake`** carries at most 40 tokens, and only connections that present a node certificate may send one. The relay answers `NodeFull` when it dropped a token on its own side; anything that happens on the device's side still gets `Ok`."
    - "**Budgets** are counted per address group (IPv4 address and /24; IPv6 /64, /56 and /48) and per node, and the strictest applies. The whole relay allows 4,000 tokens per second, 1,000 of them kept for light senders ([`limit.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-push/src/limit.rs#L53-L74))."
    - "**The `apns-collapse-id`** no longer comes from the mailbox: each device derives it from a local key, per reason and per day, so Apple sees at most 2 labels per device per day. The trade-off: a newer banner can replace one from another conversation."
    - "**Operators** create the relay's key with `barking-push seal-keygen --out <file>` and print its public half with `seal-public --key <file>`. Key ids start at 3. Steps: [push relay docs](https://github.com/NaKoCorp/Barking/blob/v0.12.0/docs/en/server/push.md)."
---
## The one wake-up iOS allows

On an iPhone, Barking wakes the app with an Apple push that carries no content. The node that keeps your mailbox asks for the wake-up through a stateless relay, using a token only that relay can open. The Notification Service Extension then fetches and decrypts the message on the iPhone itself, inside the 25 seconds iOS grants it.

That design comes from a wall every messenger without a central server hits on iOS. The app cannot keep a connection open in the background, so something has to wake it up, and iOS offers few ways:

- **`BGAppRefreshTask`** runs when iOS decides, sometimes hours later, and never after the user force-quits the app.
- **Silent pushes** are throttled. iOS delivers them when it sees fit.
- **PushKit** is reserved for calls.
- **A visible push**, handled by a Notification Service Extension, is the only reliable wake-up. And only the holder of the app's APNs key can send one: the publisher of the app.

So for iOS, one central piece is unavoidable. Barking cannot remove it. It makes it as small and as blind as it can. For now that piece, `barking-push`, is run by NakoCorp alone, because Apple sends pushes only for the developer account that publishes the app. The rest of this article shows what that relay can and cannot learn.

Everything here was checked against Barking [v0.9.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.9.0) (commit `c41eddf`). The iOS app is in private testing, on a TestFlight that is not open to the public.

## Nodes wake, senders don't

The obvious design is to have the sender ask for the push. Barking does not do it: the relay would then see the sender's IP address next to the recipient's iPhone, which is the exact link a messenger should not hand out.

Instead, the iPhone subscribes with the nodes that keep its mailboxes. Mailboxes change every day, as [Hiding who talks to whom](/en/blog/hiding-who-talks-to-whom/) explains, so the app subscribes for each day ahead, [seven days](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L25) at a time. When a message lands in a mailbox, the node that holds it asks the relay to wake the iPhone. The sender never takes part.

<figure>
{% diagram "wake-path" %}
<figcaption>Solid lines carry the message, dashed lines carry only the wake-up. The sender deposits, the node asks for a wake-up, the relay opens the token and calls APNs, the extension fetches the message from the node.</figcaption>
</figure>

A node says whether it accepts subscriptions in its answer to `Hello`, with a single `wake` flag. The operator can turn it off with `[wake] enabled = false`; it is [on by default](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/mod.rs#L47).

Each mailbox has five responsible nodes, as [A messenger without a central server](/en/blog/no-central-server/) describes. The iPhone subscribes with [three of them](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L30). The number is not arbitrary. The sender deposits its first [three copies](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/plan.rs#L19) on three of the five, and 3 + 3 > 5: when the sender and the recipient agree on who the five are, at least one node holds both a copy and a subscription. The first wake-up does not wait for the nodes to replicate between themselves. A node that was asked to wake and did not is left out of the plan for [24 hours](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L34).

## A token only the relay can open

What the iPhone leaves on a node is a sealed token. Inside it, readable by the relay only:

- the APNs device token;
- the APNs environment (production or sandbox);
- a 16-byte label of its own for this mailbox, used to group notifications;
- the day the token expires;
- the reason: a message, or a receipt.

The app seals it to the relay's X25519 key with a fresh ephemeral key, derives the encryption key with HKDF-SHA256 under the context `barking/v0/push-seal`, and encrypts with ChaCha20-Poly1305. The [header of `push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L1-L9) fixes the layout.

<figure>
{% diagram "sealed-token" %}
<figcaption>The layout of a sealed token. The node stores the whole blob and can read none of it past the first 34 bytes, which say nothing about the iPhone.</figcaption>
</figure>

Every subscription gets a new seal, so the three nodes of a mailbox never hold the same blob and cannot match their subscriptions by comparing them. An APNs token takes at most [128 bytes](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L31), and a sealed token at most [256](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L28): 203 with the largest APNs token, the rest is headroom.

The node stores the mailbox, the relay's address, the blob, a hash that lets the app cancel the subscription, and the expiry. No IP address. It also enforces its own [rules](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/mod.rs#L24-L32):

- at most 4 subscriptions per mailbox and per kind;
- an expiry at most 9 days ahead (the 7-day message lifetime, plus a day for receipts and a day of clock slack);
- a proof of work for each subscription;
- at most one wake-up per minute and per subscription.

## barking-push: a relay with no memory

`barking-push` has no database, writes nothing to disk, and keeps no log of tokens or IP addresses. It answers one request, `Wake`, which carries at most [100 sealed tokens](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/msg.rs#L27). Its answer is [always `Ok`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/server.rs#L494), whether the token opened, expired or failed at Apple: a node learns nothing about a device by asking.

Before it opens anything, the relay charges the asking peer a budget, counted per IPv4 address or per IPv6 /64: [400 tokens at once, then 200 per second](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/limit.rs#L31-L32). Once a token is open, it gets its own limit: 6 in a burst, one every 10 seconds on average, and 60 per hour. The relay tracks at most a million tokens, in memory.

The push it sends is [always the same](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/apns.rs#L19-L27):

```json
{"aps":{"alert":{"loc-key":"NEW_MESSAGE"},"mutable-content":1,"sound":"default"}}
```

`loc-key` lets iOS show "New message" in the phone's language; `mutable-content` hands the push to the extension. Priority 10, and APNs drops it after an hour if the iPhone stays offline. The `apns-collapse-id` header is the mailbox's 16-byte label, so when two nodes wake the iPhone for the same message, only one notification shows. The relay renews its APNs authentication token every 50 minutes. Its code logs no device token, no label and no APNs reason, only aggregate counters.

On the node's side, the relay's address must be public: a node refuses private addresses and port 0, so a subscription cannot point it at a machine on its own network. It sends at most 50 wake-ups per second to one relay, retries once after 5 seconds, and sets aside for 5 minutes a relay that does not answer.

## Who sees what

| Who | Sees | Does not see |
|---|---|---|
| A responsible node | a mailbox, an opaque sealed token and the relay's address | the APNs token, the iPhone, the sender, the content |
| The relay (`barking-push`) | that a node asks to wake a token; the APNs token once opened | the mailbox, the sender, the content |
| Apple (APNs) | that an iPhone receives a Barking push, and when | the mailbox, the sender, the content |
| The sender | nothing about the wake-up | that a wake-up happened at all |

None of them sees the sender or the content. Each sees one piece; the limits come from pieces put together. The iOS app shows the same table in Settings, under Transparency, in its Wake-ups section.

<div class="status-list is-limit">

- **A node and the relay cooperate.** The node knows mailbox M, the relay knows which APNs token it opened for that request. Together they link "mailbox M is this iPhone".
- **Apple and a node cooperate.** They line up the time a message was deposited with the time a push reached an iPhone.
- **The relay or the APNs key is compromised.** The attacker gets the APNs tokens and the times of the wake-ups, and can send extra "New message" pushes. They read no message.

</div>

The answer to all three is the same switch: turn off **Instant notifications**. The app cancels its subscriptions at the next full sync, and the iPhone falls back to fetching when you open it.

Receipts follow the same road. A sender can subscribe to the receipts of its own messages, to know when they were delivered. That wake-up is a background push, with no alert and no sound (`content-available`, priority 5). The relay then learns one more thing: that this wake-up is a receipt, not a message.

## 25 seconds inside the extension

When the push arrives, iOS starts the Notification Service Extension. It does a short fetch: today's and yesterday's mailboxes, from the best responsible node it knows. It decrypts and stores the messages, sends receipts if time remains, and replaces "New message" with the notification the user asked for.

<figure>
{% diagram "extension-budget" %}
<figcaption>The extension's time budget, from <code>Budget.swift</code>. The measured run on an iPhone 13 Pro took 259 ms in median: the thin mark at the very start.</figcaption>
</figure>

The [budget in the code](https://github.com/NaKoCorp/Barking/blob/v0.9.0/apple/BarkingKit/Budget.swift#L26-L30) is strict. The extension waits at most 2 seconds for the database lock, all its work ends 17 seconds after it starts, lock waits included, and closing gets 1 more second. That keeps several seconds of margin under the 25 that iOS grants. If the app holds the database, if the iPhone has not been unlocked since it restarted, or if iOS cuts the time, the push shows as it came: "New message". Nothing is lost; the message stays on the nodes.

The one measurement published so far, in [issue #12](https://github.com/NaKoCorp/Barking/issues/12): on an iPhone 13 Pro, over 12 wake-ups, peak memory was 3.3 MB in median (3.7 MB at most) and the whole run took 259 ms in median (1.3 s at most). All 12 showed the sender's name and text. The conditions were easy: one node on the local network, one message per push. Over the internet, the fetch will take longer.

What the notification shows is a setting, **Preview**: name and text, name only, or "New message". With the app lock on, it is always "New message".

## When the push never comes

The relay is down, the node's queue of [10,000 wake-ups](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/sender.rs#L35) is full, or a node simply does not wake. No message is lost in any of these cases. The messages wait on the nodes, and the app fetches them when you open it, or when iOS runs its background refresh (`com.nakocorp.barking.refresh`, about 30 seconds granted, at a time iOS picks).

The app shows where it stands. Under Transparency, the Wake-ups section lists its state, the nodes it is subscribed with, what each party sees, and the last wake-up the extension handled.

## Known limits

As of v0.9.0:

- **The relay is a central piece for iOS.** It is run by NakoCorp alone, because of Apple's rules on the APNs key. When it is down, notifications are late; messages are not lost.
- **Seven days of silence end the subscriptions.** An iPhone that goes more than 7 days without opening the app, without a background refresh and without receiving a message holds no subscription any more. It gets no push until the next time the app opens.
- **The per-token limit is approximate** when several instances of the relay run, since each counts on its own.
- **Diverging views delay the first wake-up.** The 3 + 3 > 5 rule assumes the sender and the recipient agree on the five responsible nodes. When they do not, the wake-up waits for the nodes to replicate, or for the fallback.
- **No random delay before a wake-up.** The timing link between a deposit and a push is a known limit, not something Barking hides today.
- **No Android push.** Android fetches in the background on its own; no push wake-up is planned.

The node side is in the code you can run today. To help, run a node that accepts wake-ups (`[wake] enabled = true`, the default), following [Run a Barking relay](/en/blog/run-a-barking-relay/). Or read the sealed token format in [`crates/barking-proto/src/push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs) and report any weakness through the private channel in [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/SECURITY.md).
