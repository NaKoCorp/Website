---
version: 1
slug: "src-includes-layouts-docs-njk"
primary_target: "src/_includes/layouts/docs.njk"
related_targets: ["src/docs"]
---

# Surface brief: documentation (/en/docs/, /fr/docs/)

Scope: the docs home and every docs page, all versions, both languages. Mode: Read.
Audience: relay operators, CLI users, iPhone users, contributors (see PRODUCT.md). Job: install, run or use one part of Barking without asking. Source: Markdown in the Barking repo at a release tag (docs/en, docs/fr); figures are site templates called by name.
Constraints: established NakoCorp world (tokens.css, blog.css), readable without JS, no third-party script, EN/FR at the same path, Paper/Ink.

## Direction contract

THESIS: The docs are organised by what you came to do, not by crate. Refuses the category default of a flat alphabetical sidebar opening on a wall of links: the home is four jobs, and every procedure is a numbered route you can see your place on.

OWN-WORLD: The incumbent NakoCorp world, unchanged: Paper/Ink surfaces, hairline borders, purple only for the current place and the primary action, Fira Code for headings, `// eyebrows`, commands and the step numbers; system sans for prose. Terminal-coloured code blocks in both themes. Transport colours appear only inside figures that show a message path.

STORY: The visitor sees which part of Barking they are reading about and at which release, picks their job, follows numbered steps with copyable commands, understands the mechanism through one figure per concept, and knows the limits before they rely on it.

FIRST VIEWPORT: Docs home. Left: eyebrow `// docs`, H1 naming Barking documentation; the release is shown once, in the docs bar, one-line lead. Below, four job cards in a 2x2 grid of equal height: Run a relay, Use the CLI, Use the iPhone app, Check what you run (security, verify). Right column on desktop: an animated figure of a packet travelling phone -> relay -> phone, labelled with the three parts the docs cover. The version control sits in the docs bar; the language switch stays in the site nav. Inner pages: left section tree (sticky), prose at 70ch, right "On this page" (sticky), version banner when not latest.

FORM: Task-first index with step rail; position 4 on my ranked list (1 three-column classic, 2 product tabs, 3 route-map home, 4 task-first + step rail, 5 single long manual per product, 6 terminal-framed CLI pages, 7 scrollytelling concept pages). seed:1bce18e31b9c3936 (roll lead; dealt 4, 6, 5). Signature interaction: the step rail, a vertical hairline with Fira Code step numbers where the step in view fills with the accent; copy buttons on commands.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
