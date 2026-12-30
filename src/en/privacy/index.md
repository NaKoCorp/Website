---
title: Privacy policy
description: What the Barking app keeps, what leaves your iPhone, and who can see what. The short version is that NakoCorp has nothing to read.
lang: en
altUrl: /fr/confidentialite/
eyebrow: privacy
layout: layouts/page.njk
permalink: /en/privacy/
updated: 2026-12-30
---

This policy covers the Barking app for iPhone and the network services NakoCorp runs for it (relay nodes and the notification relay). Barking is free software under AGPL-3.0: every statement below can be checked in [the source code](https://github.com/nakocorp/barking).

Barking is a prototype. It has not been externally audited. Do not rely on it for sensitive communications yet.

## In short

- No account, no phone number, no e-mail address. Your identity is a key pair created on your iPhone.
- Messages are end-to-end encrypted. Nodes only carry sealed packets and never see who sent them or what they say.
- Each message is signed by the device that sent it: its recipient can prove who wrote it, for example to NakoCorp in a report.
- No advertising, no tracking, no analytics, no crash reporting, no third-party SDK.
- One optional third-party service: GIFs, stickers, clips and memes come from Klipy, a US company. It is off until you turn it on. See [Klipy](#klipy-gifs-stickers-clips-and-memes).
- When no relay answers, the app may download a backup list of relays from nakocorp.com. GitHub, which hosts the site, then sees your IP address. You can turn this off. See [The backup relay list](#the-backup-relay-list).
- NakoCorp keeps no record of your contacts, your messages or your device. A report you send is the exception: see [What NakoCorp collects](#what-nakocorp-collects).

## What stays on your iPhone

Your contacts, your messages, your keys and the app's journal are stored in one database on your iPhone, encrypted with SQLCipher. Its key is protected by the iPhone's Secure Enclave when the device has one, otherwise by the keychain, and is bound to this device.

- The database is excluded from iCloud and computer backups.
- The journal shown in the Transparency screen (what the app did and which paths messages took) is kept 30 days on the iPhone and never sent.
- Your recovery phrase (24 words) is shown once and not kept by the app. If you export it as a PDF, the file is encrypted with the password you choose.
- **Erase Barking** (Settings › Security) deletes the database, the keys and the app's files from the iPhone. Your contacts are not told.

## What leaves your iPhone

**Your contact card.** When you share your code or link, the other person receives your display name, your devices' public keys and their key packets. You choose who gets it. No phone number or e-mail address is in it.

**Messages.** Each message is encrypted for each of the recipient's devices (PQXDH key exchange, then the Double Ratchet) before it leaves your iPhone. It travels as a fixed-size sealed packet, left in a mailbox whose identifier changes every day. A packet holds no sender identity.

**The moderation list.** The app asks the nodes for NakoCorp's signed list of excluded identities, about once an hour. The request says nothing about you: every app makes it. See the [moderation page](/en/moderation/).

**Admission requests.** Once a day, the app asks NakoCorp's admission gate for a batch of 128 tokens, through a node it already uses, and each message it sends carries one of them. The request is signed by your device, so the gate knows which identity asks, and sealed for the gate, so the node that passes it on cannot read it. The tokens are signed blind: the gate cannot recognise them afterwards, and a node that receives a message learns only that it comes from an identity NakoCorp has not excluded. See the [moderation page](/en/moderation/).

**Delivery receipts.** When a message arrives, the recipient's app publishes a receipt that proves delivery without revealing who received it. Your contact then sees "Received". There are no read receipts and no typing indicators.

**Notification tokens.** If instant notifications are on, your iPhone seals its Apple notification token so that only the notification relay can open it, and leaves that sealed token with a node. You can turn instant notifications off in Settings › Notifications. Messages then arrive when you open the app or during an iOS refresh.

**The backup relay list.** Only when no relay answers, the app may contact nakocorp.com. See [below](#the-backup-relay-list).

## Who can see what

**Nodes** (relays) store sealed packets for at most 7 days, plus the receipt that a packet arrived. Like any internet server, a node sees the IP address your iPhone connects from. Nodes use addresses only in memory, to limit abuse, for the duration of the connection: they do not write them to disk or to their logs. Their logs contain no address, no mailbox and no message.

**The notification relay** (`barking-push`) opens a sealed token only to ask Apple to wake an iPhone. It stores nothing: no token, no address, no mailbox. To limit abuse it keeps, in memory and for at most an hour, a hash of the token.

**Apple** delivers the notification. It sees that an iPhone receives a Barking notification, never the content: the notification only says "New message". The app then decrypts the message on the iPhone to show the sender's name or the text, depending on your preview setting. With the app lock on, notifications always say "New message".

**The person you write to** can prove that you wrote a message: each message carries the signature of the device that sent it, checked on arrival. Barking used to let anyone deny a message afterwards; it no longer does, so that a report can be verified.

**The admission gate**, run by NakoCorp, sees each day which identities and devices ask for tokens, and how many batches of 128 they take. It sees no IP address, no contact, no mailbox and not what the tokens are used for. It writes none of this down: it keeps its counters in memory for the day only and logs totals.

**GitHub Pages**, which hosts nakocorp.com, sees the address of each node that fetches the moderation list or the backup relay list. It sees the IP address of your iPhone when the app downloads that relay list itself.

**None of them sees the sender or the content.** One limit remains: a node that cooperates with the notification relay or with Apple could link a mailbox to an iPhone. Turning instant notifications off prevents it.

## The backup relay list

This applies to the versions of the app after 0.17.

Barking needs a relay to send and receive messages. So that it can find others when none of those it knows answers, NakoCorp publishes a signed list of relays. The app usually gets it from the relays themselves, about once a day. The relay then sees that you ask for the list and which one you already hold, besides your IP address, which it sees anyway.

If no relay answers, not even those of the list the app already holds, the app downloads the list from www.nakocorp.com over HTTPS. It does so only while it is open, at most every 6 hours after a valid list and every 15 minutes after a failure. The app then connects to the relays of the list, and they see your IP address, like any relay.

- **GitHub**, which hosts the site, sees your IP address, which reveals your approximate location, and when the request is made. It can tell that you use Barking. GitHub [logs the IP addresses of visitors to the sites it hosts, for security purposes](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection).
- **Your network** and your DNS resolver can see that your iPhone looks for www.nakocorp.com.
- **The request** says only "Barking". It carries no name, no Barking identifier, no app version, no cookie, no contact and no message.
- **NakoCorp** does not receive your IP address: GitHub does not give it to us.

**Outside the European Union.** GitHub is a company in the United States. [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) applies to what it receives.

This download is **on by default**, because it is of use only when nothing else answers. To turn it off, open the Network tab and turn off **Backup relay list**: the app then never contacts the site, and gets the list from relays only. The setting applies to this iPhone alone. The Transparency screen counts, day by day, how many times this iPhone contacted the site, and keeps that count 90 days on the iPhone.

## Klipy: GIFs, stickers, clips and memes

The GIFs, stickers, clips and memes you can send in Barking come from Klipy, a company in the United States. The app embeds no code from Klipy: it calls Klipy's service over HTTPS. This is **off by default**, and while it is off Barking never contacts Klipy.

You turn it on in Settings › Media, after a warning that says what follows. The setting applies to all your linked devices. Once it is on, your iPhone connects to Klipy directly, without going through NakoCorp or the nodes, and Klipy receives:

- your IP address, which reveals your approximate location;
- the searches you type;
- which items you send and show, and when.

By matching these requests, Klipy can work out who you exchange them with. If only one of two correspondents has turned media on, Klipy sees only that person's side.

Barking sends Klipy no name, no Barking identifier, no contact and no message. A message with a GIF carries only the item's Klipy identifier and its size, sealed like any other message: nodes see nothing more.

When you receive an item while media is off, the app shows a placeholder and requests nothing. With media on and **Load automatically** off (the default), each item in a conversation is requested from Klipy only when you tap it.

**Outside the European Union.** This data goes to Klipy in the United States. NakoCorp does not receive it and does not control what Klipy does with it or how long Klipy keeps it: [Klipy's privacy policy](https://klipy.com/support/privacy-policy) applies.

You can turn media off at any time in Settings › Media. The Transparency screen counts, day by day, how many times this iPhone contacted Klipy, without what was searched or shown.

## What NakoCorp collects

Nothing about your use of Barking, unless you report someone. The admission gate sees each day which identities ask for tokens, as described above, and forgets it with the day. NakoCorp has no account database, no copy of your contacts or messages, and no analytics. The privacy label of the App Store lists three items, none linked to your identity and none used to track you: a device identifier, which is the sealed notification token described above; search history, which is what you type in the media search and goes to Klipy only if you turned media on; and other data, which is the IP address GitHub receives if the app downloads the [backup relay list](#the-backup-relay-list).

**A report.** When you report a contact and send the e-mail, NakoCorp receives your code, the contact's card (their name and their devices' public keys), the reason, and the text of the messages you chose, with their dates. Never a photo, a video or a file. We use it only to handle the report. If it leads to an exclusion, we keep it while the exclusion lasts and can be contested; otherwise we delete it once the report is settled. The person you reported is never told who reported them.

**The moderation list.** For each excluded identity, NakoCorp publishes a hash of it and the day of the decision, in a signed list anyone can read, described on the [moderation page](/en/moderation/). Anyone who knows an identity's code can check whether it is excluded.

**An appeal.** If you contest an exclusion, your e-mail carries a statement signed by your device. We use it, and your address, only to answer you.

If you write to [support@nakocorp.com](mailto:support@nakocorp.com), we use your e-mail address and your message only to answer you, and delete them once your request is settled.

## This website

www.nakocorp.com uses no cookies, no analytics and no advertising. It remembers your language, your theme and the blog articles you have read in your browser's local storage; this never leaves your browser. The site is hosted by GitHub Pages, which receives your IP address to serve the pages. The site hosts its fonts itself: no font service receives your IP address.

## Your rights

Under the GDPR you may ask to access, correct or delete personal data about you, or object to its processing. Because NakoCorp holds no data about your use of the app, apart from a report you sent, there is usually nothing to hand over: your data is on your iPhone, and **Erase Barking** deletes it. For the data Klipy receives if you turned media on, write to Klipy. For your IP address when the app contacts our site, write to GitHub. For any question, write to [support@nakocorp.com](mailto:support@nakocorp.com). You can also complain to the CNIL (cnil.fr) or to your own data protection authority.

## Children

Barking is not directed at children.

## Changes

We will update this page when the app or the services change what they handle. The date at the top shows the last change. The history of this page is public in [the website's repository](https://github.com/nakocorp/website).

## Contact

NakoCorp, France. [support@nakocorp.com](mailto:support@nakocorp.com)

See also the [terms of use](/en/terms/).
