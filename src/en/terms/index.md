---
title: Terms of use
description: The rules for using the Barking app and the network services NakoCorp runs. No objectionable content, no abuse, how to block or report a contact, and when NakoCorp excludes an identity.
lang: en
altUrl: /fr/conditions/
eyebrow: terms
layout: layouts/page.njk
permalink: /en/terms/
updated: 2026-12-13
---

These terms cover your use of the Barking app for iPhone and of the network services NakoCorp runs for it (relay nodes and the notification relay). By using Barking, you agree to them.

Barking is a prototype. It has not been externally audited. Do not rely on it for sensitive communications yet.

## Who provides Barking

Barking is published by NakoCorp, in France. The app and the server software are free software under AGPL-3.0: [the source code](https://github.com/nakocorp/barking) is public. That licence governs what you may do with the code. These terms govern something else: the use of the app and of the services NakoCorp runs.

Barking has no accounts and no central server. Nodes run by other people are the responsibility of those who run them.

## Acceptable use

There is no tolerance in Barking for objectionable content or for abusive users. You agree not to use Barking to send or spread:

- content that is illegal;
- child sexual abuse material;
- harassment or threats;
- intimate images of a person shared without their consent;
- spam.

You also agree not to try to disrupt the network or the services NakoCorp runs, to get around their limits, or to get around an exclusion, for example by coming back under a new identity to reach the same people.

You are responsible for what you send.

## What you can do

**Choose who writes to you.** Barking has no directory: only someone whose card you added can write to you.

**Block a contact.** Tap the contact's name in the conversation, then **Block this contact**. Their messages stop reaching you and the conversation disappears, on all your devices. They are not told.

**Report a contact.** Use the **Report** action, on the contact's page or on a contact request. You choose a reason, then the messages you received from this contact that you want to attach: none is chosen for you. The app shows exactly what will leave, asks for your agreement, and prepares an e-mail to [support@nakocorp.com](mailto:support@nakocorp.com) with a report file sealed so that only NakoCorp can open it. Photos, videos and files are never attached: only the text of the chosen messages, and what each attachment was. You can also write to that address directly. Never include your recovery phrase.

If someone is in danger, contact the emergency services or the police first.

## What NakoCorp does with a report

We review every report within 24 hours and act within what is technically in our power.

That power is set by the way Barking is built, and we would rather say what it is:

- Messages are end-to-end encrypted. NakoCorp cannot read them. Each message is signed by the device that sent it, so NakoCorp can verify who wrote a message you send us in a report, and only those.
- There are no accounts. NakoCorp can exclude an identity: the official app then refuses its contact requests and its messages, for everyone. See [Exclusion](#exclusion) and the [moderation page](/en/moderation/).
- Nodes carry sealed packets that hold no sender identity. NakoCorp cannot pick out one person's messages on its nodes.

Blocking takes effect at once, on your devices only. An exclusion takes a few hours to reach every app. For our part, we answer you, we exclude the identity when the facts warrant it, and we cooperate with the competent authorities as the law requires.

## Exclusion

**Grounds.** NakoCorp excludes an identity when a report shows, from messages it could verify, that it was used for what [Acceptable use](#acceptable-use) forbids.

**Effect.** The official app refuses to send anything from an excluded identity and drops what it receives from one. Someone excluded still receives messages and can still read their conversations. Their contacts see that NakoCorp excluded this identity, and since when.

**What is published.** NakoCorp publishes, in a signed list described on the [moderation page](/en/moderation/), one hash per excluded identity and the day of the decision. No name, no message and no reporter. Anyone who knows an identity's code can check whether it is in the list.

**Duration.** An exclusion lasts until it is lifted.

**Appeal.** In the app, **Contest by e-mail** prepares an e-mail to [support@nakocorp.com](mailto:support@nakocorp.com) with a statement signed by your device, which proves the identity is yours. NakoCorp answers within 7 days, with the reason and the facts it relied on, never the identity of the person who reported. If the appeal is accepted, the identity leaves the list at the next update.

**Limits.** An exclusion does not stop someone from creating a new identity, which costs about a minute of computing, or from using a modified app. It stops them from reaching anyone through the official app under the excluded identity.

We use a report, and your e-mail address, only to handle it, as the [privacy policy](/en/privacy/) describes.

## No warranty

Barking is provided free of charge, as it is, without warranty of any kind, to the extent the law allows. It is a prototype: it can lose messages, stop working or change without notice, and NakoCorp may change or stop the services it runs. Nothing in these terms limits the rights that the law gives you and that cannot be set aside.

## Governing law

These terms are governed by French law.

## Changes

We will update this page when the app or the services change. The date at the top shows the last change. The history of this page is public in [the website's repository](https://github.com/nakocorp/website).

## Contact

NakoCorp, France. [support@nakocorp.com](mailto:support@nakocorp.com)
