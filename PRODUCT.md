# Product

<!-- impeccable:product-schema 1 -->

<!-- First written 2026-12-04 from the blog's design notes, the Barking README
     and the maintainer's requests; facts marked (inferred) were not confirmed
     one by one. Revised 2026-12-22 for the dot sky identity the site now
     carries. The rules of that identity are in design/DESIGN.md, the
     foundation's copy: this file says how the site uses them. -->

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
- No third-party script, font or request, no tracker, no analytics.
- Facts come from the Barking repository at the documented release; a page that contradicts the code is a bug.
- Each page's HTML stays under 60 kB once compressed; a page holds at most three live scenes, the blog index and an article one each (`tests/weight.test.js`).

## Brand Commitments

The identity is NakoCorp's "dot sky". Its rules, values and vocabulary are in [design/DESIGN.md](design/DESIGN.md), copied from the design foundation and never edited here. What the site does with them:

- **A sky of dots pictures the network.** A relay, a phone, a route and the message each have their own shape on a grid of dots; a scene tells one short story with them (a message crossing relays, four transports, a sealed packet). Words are real text beside the sky, on small plates or in the key under it, never drawn in dots.
- **Grades say how much of the sky a page carries.** Grade 3 (dots as a major region of the page, a live scene or, on the network map, the map itself drawn in dots): the home page, the blog index, each article's cover, the docs home, the network map, the sponsor page. Grade 2 (Blanche in one picture, one sentence, one action): not found, a search with no result, the `/card/` and `/node/` pages and the redirect pages. Grade 1 (tokens, Fira Code, hairlines, pixel icons, no sky): article bodies, docs pages, transparency, support, moderation. Grade 0 (tokens only): privacy and terms.
- **Blanche, the samoyed,** is the mascot. A page shows her at most once in a live scene or a placed picture: in the home page's first scene, on the covers that welcome a reader (why Barking, the first message), on the grade 2 pages. A list of articles may show her again inside a cover's still, which is that cover's own picture. Never on the sponsor page, on the network map, or beside an amount of money, a threat or a legal step.
- **Covers are scenes.** Each article has its own, live under its title and as a still wherever the article is listed; a draft, or an article whose front matter says `cover: default`, takes the default cover, a quiet sky.
- **Pixel icons** from the foundation's set, at 12, 24 or 36 px, in the colour of the text beside them; an icon beside its word is decoration, and an arrow that points somewhere follows its word.
- **The same purple** as the only brand colour, Paper and Ink as two sets of values for the same tokens, Fira Code for headings and interface, the system sans for reading, borders rather than shadows, no em dash in interface text.
- **Diagrams** keep their solid hairline frame, and a thing in a diagram takes the colour its article's cover gives it. On the network map a plus is a relay or a group of close countries, and the list under the map names each one. On the sponsor page's zones diagram a relay that is down loses its centre dot, an empty ring in amber, never red: down is offline, not a threat.
- Logo `src/assets/nakocorp-logo.svg`; tokens in `design/web/tokens.css`.

## Evidence on Hand

- Barking README, `docs/VERIFYING.md`, `deploy/README.md`, `docs/deploy/*`, the CLI source (`crates/barking-cli`), the iOS app (`apple/`).
- Blog diagrams in `src/_includes/diagrams/`; covers described in `covers/<translationKey>.json` and drawn into `covers/dist/` (README, Covers).
- Live network census (`network/nodes.json`).
- No testimonials, user counts or benchmarks exist: never invent them.

## Product Principles

1. Precision over persuasion: show the mechanism, with numbers that can be checked.
2. Honest limits next to every capability.
3. Everything readable without JavaScript; motion explains. A diagram plays its mechanism once. A sky tells its story once, then, with a script, its stars twinkle and the story plays again every ten seconds while the scene is in view, with a Pause button beside it; without a script only the home page's first scene plays, once (the one figure marked `data-autoplay`), the other scenes and every cover stay still, and under reduced motion nothing moves.
4. Two languages of equal quality.

## Accessibility & Inclusion

WCAG 2.2 AA in both themes. The rule: shapes, states and categories are told apart by form or by a word, not by colour alone, and a link inside a sentence or a meta line is underlined. It has an open gap, in the foundation's drawings rather than in the site: in a sky, a phone and a phone that has received the message differ by colour alone, and so do the four transport routes. The foundation owns that fix; `design/` is never edited here. Keyboard navigation with a visible focus ring; targets of at least 24 px, 44 px under a coarse pointer; no single-key shortcut. Every scene is one image with a title and a description in the page's language, its key a named list, nothing inside it focusable. Nothing scrolls sideways at 320 px and nothing is clipped with the text at 200 %. Anything that moves for more than five seconds can be paused or stops by itself, and `prefers-reduced-motion` stops it all.
