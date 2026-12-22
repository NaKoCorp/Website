# Product

<!-- impeccable:product-schema 1 -->

<!-- Written 2026-12-04 from docs/superpowers/specs/2026-11-18-blog-design.md,
     the Barking README and the maintainer's requests. The maintainer asked to
     proceed without the interview: facts marked (inferred) were not confirmed
     one by one. -->

## Platform

web

## Users

- People evaluating Barking from Hacker News, Reddit (r/rust, r/privacy, r/selfhosted), Mastodon, Lobsters: technical readers who judge the project on precision.
- Relay operators who run `barking-node` (and `barking-push`) on a VPS, a home server or a Mac, with Docker, Compose or systemd.
- CLI users who create an identity, add contacts and sync from a terminal.
- iPhone users of the Barking app (iOS 26 or later), who need help with identity, contacts, verification and devices. (inferred: the support page was written for them)
- Contributors and cryptography reviewers.

## Product Purpose

nakocorp.com presents Barking, an open-source, end-to-end encrypted messenger that does not depend on a central server, and publishes its blog, its network map and, from December 2026, its documentation. Success: a reader understands what Barking does and does not do yet, and can install, run or use each part without asking.

## Positioning

No phone number, no central server: identities are keys, messages travel as packets through self-hosted relays or by hand, post-quantum session setup, reproducible releases verified without a maintainer key. The site says only what the code does.

## Operating Context

- Static site built with Eleventy 3, hosted on GitHub Pages, deployed by GitHub Actions; hourly rebuild for the network census.
- Bilingual EN/FR everywhere; French is written, not machine-translated.
- Paper (light) and Ink (dark) themes, switchable, readable without JavaScript.
- Documentation sources live in the Barking repo (`docs/en`, `docs/fr`), versioned with each release.

## Capabilities and Constraints

- Barking is a prototype: not externally audited, relays can see client IP addresses. Every page that describes security says so.
- No third-party script, no tracker, no analytics.
- Facts come from the Barking repository at the documented release; a page that contradicts the code is a bug.

## Brand Commitments

- NakoCorp design system: Fira Code for headings, `// …` eyebrows, buttons and code; system sans for reading; purple as the only brand colour; borders over shadows; transport colours (BLE, Wi-Fi, LoRa, internet) reserved for message paths; no em dash in interface text.
- Logo `src/assets/nakocorp-logo.svg`; tokens in `design/web/tokens.css`, the foundation's copy (README, Design).

## Evidence on Hand

- Barking README, `docs/VERIFYING.md`, `deploy/README.md`, `docs/deploy/*`, the CLI source (`crates/barking-cli`), the iOS app (`apple/`).
- Blog diagrams and animated covers in `src/_includes/diagrams/` and `src/_includes/covers/`.
- Live network census (`network/nodes.json`).
- No testimonials, user counts or benchmarks exist: never invent them.

## Product Principles

1. Precision over persuasion: show the mechanism, with numbers that can be checked.
2. Honest limits next to every capability.
3. Everything readable without JavaScript; motion only explains.
4. Two languages of equal quality.

## Accessibility & Inclusion

WCAG 2.2 AA contrast in both themes, keyboard navigation with visible focus, `prefers-reduced-motion` respected by every animation, text alternatives (`<title>`/`<desc>`) on every diagram. (inferred from the blog's existing practice)
