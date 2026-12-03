---
title: See where your message went
description: "Barking keeps a route log on your phone and shows, for each relay, what it could see about your message: a sealed packet, a daily mailbox, an IP."
date: 2026-12-03T10:00:00+01:00
translationKey: see-where-it-went
tags: [barking, transparency, ios, privacy]
barking: true
draft: false
cta: Open a message's Details in the app, or run barking log on two test profiles, and tell us on GitHub what is missing from "Could see".
---
## Most apps ask you to trust them

A messenger usually shows two ticks and asks you to believe the rest. Barking shows the way the message took. On the iPhone, press and hold a message, tap **Details**, and the sheet lists every step this phone saw: sealed, deposited on a relay, received. Under each relay, one line starts with **Could see:** and says what that relay got.

Barking records each step on your device, and only there. For each relay, the app shows what it could see: a sealed packet of a given size, for a mailbox that changes every day, and the IP address of whoever deposited it.

Transparency in Barking means three things: the code and the protocol are open, each message shows its route, and each party on that route is named with what it could see. The last two are computed and kept on your phone. No server watches your messages on your behalf.

Everything here was checked against Barking [v0.10.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.10.0) (commit `480dc24`). The screenshots come from the iOS app built at that tag and run in the simulator, with the test data its own UI tests use: you, a contact named Sam, a few messages. The relay identifier `K7QX2M4A` is part of that test data. The iOS app is in private testing, on a TestFlight that is not open to the public.

## A route log that never leaves the phone

The Rust core keeps, for each message, a list of steps in a table called `route_steps`, inside the same encrypted SQLCipher database as your messages. There are [six kinds of step](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L12-L29):

| Step | Written by | When |
|---|---|---|
| `Sealed` | the core | the packet is sealed for one of your contact's devices, with its size |
| `OwnCopy` | the core | a copy is sealed for one of your other devices |
| `Deposited` | the network client | a relay accepts the packet |
| `Fetched` | the network client | the packet is fetched from a relay |
| `Opened` | the core | a received packet is decrypted |
| `AckVerified` | the core | the signed receipt for a sent packet checks out |

A relay is written down by its short identifier, the first 8 characters of its node identifier, such as `K7QX2M4A`. The core [refuses anything else](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L99-L105), so the log cannot hold an IP address or a host name.

The network client may write only two steps, and the core filters even those. [`record_route`](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L129-L157) accepts `Deposited` and `Fetched` and nothing else. It drops `Deposited` for a packet you received, and `Fetched` for a packet you sent. A deposit is recorded [as soon as the relay accepts it](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-net/src/sync.rs#L1548); the fetches of a sync are recorded [when it ends](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-net/src/sync.rs#L1088-L1095).

The steps are deleted after [30 days](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/store/mod.rs#L701), with the transparency log. A delivery keeps its own times (`sealed_at`, `deposited_at`, `acked_at`, `expired_at`), so the state of an old message still reads right after the purge. The route is never synchronized between your devices. An iPad linked to your account knows its own route, not your iPhone's.

## What the sender sees

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/sent-sheet-en-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="The Details sheet of a message sent to Sam, read as Received. Under Delivery: Sealed and saved on this iPhone, 2 devices, 16 KB; Deposited on relay K7QX2M4A, with its Could see line; Received on 1 of 2 devices; Received on all their devices, not yet. Below, Sam's devices: iPhone received, iPad on the network, then the block that says only you and Sam can read it.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/sent-sheet-en-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="The same Details sheet of a message sent to Sam, in the dark theme.">
<figcaption>The sheet of a sent message. A filled dot is a step that happened; a ring is a step still ahead.</figcaption>
</figure>

The sheet opens with your message and a row of state chips, the current one highlighted. A sent message is in one of four states:

- **Pending**: no relay has accepted it yet. It is still only on this iPhone.
- **On the network**: at least one relay accepted it.
- **Received**: a signed receipt came back from at least one of your contact's devices.
- **Not delivered**: it expired before any device confirmed it.

There is no "read" state.

Under **Delivery**, the timeline goes from top to bottom. "Sealed and saved on this iPhone" comes first, with the number of your contact's devices and the size of the packet. Then [one line per relay](https://github.com/NaKoCorp/Barking/blob/v0.10.0/apple/Barking/Features/Conversation/MessageSheetModel.swift#L382-L395), in the order of the first deposit: "Deposited on relay K7QX2M4A", its time, and the Could see line. Then "Received on 1 of 2 devices" when one of Sam's devices answered, and a ring for what is still ahead: "Received on all their devices". While the packet can still be fetched, that ring says how long: "It waits on the relays until" a date, 7 days after sealing.

Below the timeline, each of Sam's devices gets one line with its state and time: in the screenshot, the iPhone received it and the iPad has not fetched it yet. If you have other linked devices, one more line says when their copy left: "Copy for your other devices: left at 14:02." A dark block closes the sheet: "// only you and Sam can read it", with three tags, PQXDH, Double Ratchet and hidden sender.

A message that ends **Not delivered** says why. Either "Expired before a relay accepted it. It never left this iPhone.", or "None of Sam's devices picked it up within 7 days. The relay erased it." A **Retry** button sends it again.

## What the recipient sees

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/received-sheet-en-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="The Details sheet of a message received from Sam. Under Delivery, three stops on a dashed line: Sam's phone, wrote and encrypted, could see everything because it is the sender; Internet relay K7QX2M4A, fetched, could see a sealed packet for a mailbox that changes every day; iPhone, decrypted, receipt queued, could see everything because it is the recipient. Below, the block that says only you and Sam can read it.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/received-sheet-en-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="The same Details sheet of a message received from Sam, in the dark theme.">
<figcaption>The sheet of a received message: its path, as this iPhone recorded it. The text and the route are the test fixtures of the app's UI tests.</figcaption>
</figure>

A received message has no delivery state to show. Its sheet shows the path instead, as [stops on a dashed line](https://github.com/NaKoCorp/Barking/blob/v0.10.0/apple/Barking/Features/Conversation/PathModel.swift#L145-L161):

1. **Sam's phone**, wrote and encrypted. Could see: everything: it is the sender.
2. **Internet relay · K7QX2M4A**, fetched at a given time. Could see: a sealed packet for a mailbox that changes every day. Not the sender, not the text. The IP address of whoever fetched it.
3. **This iPhone**, by its name: decrypted at a given time, "receipt queued". Could see: everything: it is the recipient.

"Receipt queued" is honest wording. The receipt leaves with the next sync, and the app cannot know when that will be, so it does not print a time it would have to guess.

The same dark block closes the sheet. Under the bubble in the conversation, a small badge such as "Internet · 1 relay" opens the same path.

## What each hop could see, and what it could not

The Could see lines are short on purpose. Each part maps to a mechanism:

| The app says | Because |
|---|---|
| a sealed packet of 1 KB | A relay stores bytes, so it knows how many. The app rounds to whole kilobytes of 1,024 bytes, at least 1 KB. |
| for a mailbox that changes every day | The mailbox is derived again each day, as [Hiding who talks to whom](/en/blog/hiding-who-talks-to-whom/) explains. A relay cannot follow one conversation from day to day by its mailbox. |
| Not the sender, not the text | The text is end-to-end encrypted, and the sender is hidden inside the sealed part: the relay has no field to read it from. |
| The IP address of whoever deposited it | A relay sees the network connection that hands it the packet. Barking does not hide IP addresses today. |

The command line says the same at more length. Each entry of `barking log` spells out what relays see. Two lines from a test exchange between two profiles with the v0.10.0 CLI, cut where marked:

```text
[2026-12-03 22:04:59] Encrypted packet of 245 bytes (small tier), expires on 2026-12-10 22:00 UTC. The mailbox is temporary: it changes every day and does not reveal your contact's real identity. Relays see: the size, the type (message or acknowledgement), the hop count, a packet identifier, the mailbox, the expiry. They do not see: who you are, whom you are writing to, the content.
[2026-12-03 22:05:00] Your packet 9038549f has arrived: the acknowledgement has been verified. Relays see: the size, the type (message or acknowledgement), the hop count, a packet identifier, the mailbox, the expiry. […]
```

The layers of a packet, the connection, the clear header and the sealed content, are drawn in [Trust no node. Not even ours.](/en/blog/trust-no-node/#what-a-relay-sees)

Could see describes what a relay receives, not what it keeps. A dishonest relay can log the size, the IP address and the time, and keep them past the packet's life. The app cannot check that from the outside. That article also lists what a hostile relay can and cannot do.

## What the log cannot know

Each phone writes down only what it took part in. That leaves two blind spots, and they are part of the design.

<figure>
{% diagram "two-views" %}
<figcaption>One message, two route logs. Each phone records its own half; neither sees the other's relay.</figcaption>
</figure>

**The sender never sees the fetch.** A relay does not know who deposited a packet, so it cannot tell them it was picked up. What comes back is Sam's signed receipt, and the sender records that as `AckVerified`. If a sync ever reads back a packet you sent, the core drops the `Fetched` step on purpose.

**The recipient never sees the deposit.** Sam's phone knows the relay it fetched from. It does not know where you deposited the packet, which may be another relay that replicated it. Relays share copies of a mailbox between themselves, as [Delivered once, deleted everywhere](/en/blog/delivered-once-deleted-everywhere/) describes.

A few more things the sheet cannot show:

- **Older messages.** A message older than 30 days, or received before this feature existed, shows "Path not recorded".
- **Reading.** There is no read state, and no step for it.
- **Mesh hops.** Bluetooth LE, Wi-Fi, LoRa and gateways are planned, not shipped. The code leaves room for them: new steps [go at the end of the list](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L12-L13).

And the log is not proof of what a relay did. It is what this phone observed.

## The transparency view

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/transparency-en-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="Settings, Transparency. The Where my data is section lists the encrypted database on this iPhone, how its key is protected, nothing in clear on the nodes where packets stay at most 7 days, and the journal and paths, kept 30 days on this iPhone and never sent. Below, the Wake-ups section.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/transparency-en-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="The same Transparency screen in the dark theme.">
<figcaption>Settings › Transparency. Wake-ups reads Off: this test build has no wake-up relay.</figcaption>
</figure>

The same log, with everything around it, sits in **Settings › Transparency**, whose row in Settings reads "What this phone did, and who could see it":

- **Journal**: the core's events, grouped by day. A filter switches between Everything and **Keys and devices**, the events to watch first: key changes, devices added or removed, unreadable messages.
- **Where my data is**: the encrypted database on this iPhone; how its key is protected (by the Secure Enclave when the phone allows it); "Nothing in clear on the nodes", where packets stay [at most 7 days](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-packet/src/lib.rs#L22); and the journal and paths, "Kept 30 days on this iPhone, never sent."
- **Wake-ups**: who sees what when a push wakes the phone, covered in [Push notifications without telling Apple who you talk to](/en/blog/push-without-apple/).

On a computer, `barking log` prints the same journal, newest last, 50 entries by default (`--limit` changes it).

The point of the sheet is that you can check it. If a Could see line leaves out something a relay can learn, or says it in a way you cannot follow, open an issue or a discussion on [github.com/NaKoCorp/Barking](https://github.com/NaKoCorp/Barking/issues). The CLI of the [latest release](https://github.com/NaKoCorp/Barking/releases/latest) is enough to try `barking log` between two test profiles.
