# NakoCorp Website

Website of [NakoCorp](https://www.nakocorp.com): the home page of [Barking](https://github.com/nakocorp/barking), the open-source, end-to-end encrypted messenger, its bilingual (EN/FR) blog, its documentation, its network map and its sponsor and transparency pages. Hosted on GitHub Pages.

## Stack

[Eleventy](https://www.11ty.dev/) 3 on Node 22 (see [.nvmrc](.nvmrc)), Nunjucks and Markdown templates, plain CSS and browser JavaScript, tests with `node --test`. The build outputs a static site to `_site/`.

- Every page exists in English and in French: the home page at `/` and `/fr/`, everything else under `/en/` and `/fr/`, and each of these pages links to its twin in the other language. Four pages speak both languages at one address instead: `/blog/` (it routes visitors to their language), `/card/` and `/node/` (the web side of the app's links) and `404.html`.
- The blog lives under `/en/blog/` and `/fr/blog/`, with two feeds per language, Atom (`/en/feed.xml`, `/fr/feed.xml`) and RSS 2.0 (`/en/rss.xml`, `/fr/rss.xml`), a `/sitemap.xml`, and a `/blog/` page that routes visitors to their language.
- Every page reads whole without JavaScript. The scripts only add to it, for example the Paper/Ink theme switch, the scenes' repeat and Pause button (`sky.js`), the blog list's search and topics, copy buttons, the docs' version menu, the network map's census age and scroll reveals.
- No third-party script, font or request. Fira Code is served from the site's own files.

## Structure

```
src/home.njk           the home page, once per language (markup in src/_includes/home.njk, strings in src/_data/home.js)
src/en/, src/fr/       pages and articles per language (blog/, sponsor, transparency, network, legal pages)
src/docs/              the documentation pages, built from the cached Barking docs (see Documentation)
src/assets/            CSS, JS, logo, blog assets (Open Graph images), copied as-is
src/_includes/         layouts, partials, article diagrams (diagrams/<translationKey>/<name>.njk)
src/_data/             site data
src/CNAME              custom domain (www.nakocorp.com), copied to _site/
design/                the design foundation's copy (see Design); never edited by hand
covers/                one cover description per article; covers/dist/ holds what is drawn from them
lib/                   pure logic (blog data, design files, i18n, docs, network, finances)
tests/                 node:test suites, with helpers in tests/helpers/
scripts/og-image.html  Open Graph image generator (command in its header comment)
eleventy.config.js     Eleventy configuration
```

## Design

The site's identity, "Dot sky", comes from the NakoCorp design foundation, kept in NakoCorp's Barking-Cloud repository. Two folders at the root of this repository hold what it gives the site. Both are written by its tools, run by a person from a Barking-Cloud checkout on `main`, and never edited by hand:

- `design/`: the foundation's copy (`node design/scripts/sync.mjs website <site clone> --into design`): the token file, `sky.css` and `sky.js`, the mascot, the pictograms and pixel icons, the shared sky scenes, the public part of its rules ([design/DESIGN.md](design/DESIGN.md)) and a manifest.
- `covers/`: one description per article, `covers/<translationKey>.json`, and `default.json` for an article without one; `covers/dist/` holds what `node design/scripts/covers.mjs <site clone>` draws from them, with a manifest.

`tests/design.test.js` checks every file of both folders against its manifest, and that the covers were drawn with the copy present; its message names the command that repairs a file. The build serves only what a page loads, under `/assets/design/` and `/assets/covers/`; templates inline the rest with the `sky`, `cover`, `icon` and `picto` shortcodes ([lib/design.js](lib/design.js)).

[PRODUCT.md](PRODUCT.md) says how the site uses the identity: which pages carry a sky, where Blanche the samoyed appears, and the weight a page may have.

The art (everything under `design/art/`) and the covers (everything under `covers/`) are © NaKoCorp under AGPL-3.0-only: see [design/ART-LICENSE.md](design/ART-LICENSE.md) and [covers/dist/ART-LICENSE.md](covers/dist/ART-LICENSE.md). The token and sky files are code, under the site's licence.

## Local preview

```bash
npm ci
npm run serve
```

Then open the URL Eleventy prints (usually `http://localhost:8080`). `npm run build` writes the site to `_site/`.

## Tests

```bash
npm test
```

The tests build the site from temporary copies of `src/` named `.tmp-src-*` at the repo root. A crashed run can leave some behind. They are safe to delete.

## Documentation

The documentation is not written here: it is the `docs/` folder of each [Barking](https://github.com/NaKoCorp/Barking) release, from the `floor` in [barking-docs.json](barking-docs.json) up to the newest `vX.Y.Z` tag (the highest patch of each minor). `npm run docs:fetch` downloads them into `.docs-cache/` (git-ignored), and the build reads that cache. The Pages workflow runs the same command before building, every hour, so a new Barking release and its documentation reach the site within the hour, with no pull request here. (A local build without a cache simply has no documentation section.)

To hold the site on a given release, add `"latest": "X.Y.Z"` to barking-docs.json: the fetch then stops there, and fails while that tag does not exist yet. `node scripts/fetch-docs.js --plan` prints the releases a build would publish.

To preview docs you are still writing, point the fetch at a Barking checkout: `BARKING_DOCS_LOCAL=../Barking npm run docs:fetch` uses its `docs/` as the release in its `.release-please-manifest.json`.

## Writing an article

An article is two files, one per language, in `src/en/blog/` and `src/fr/blog/`. Both share the same `translationKey` in their frontmatter, and the language comes from the folder.

```yaml
---
title: Why Barking
description: One sentence, 160 characters at most.
date: 2026-11-18T10:30:00+01:00   # the time only orders same-day articles; pages show the day (in Paris)
updated: 2026-12-01        # optional: set it when you edit a published article; shown as "Updated <date>" / « Mis à jour le <date> », must not be before date
translationKey: why-barking
tags: [barking]
barking: true
draft: false
cta: Try the prototype and tell us what breaks.   # optional, a line above the common call to action
cover: default             # optional: the default cover, until the article has one of its own (see Covers)
---
```

- A published article without a published translation (same `translationKey` in the other language) fails the build.
- Drafts (`draft: true`) are neither written nor listed. To preview them: `BLOG_DRAFTS=1 npm run serve`.
- Articles go through Nunjucks before Markdown (`markdownTemplateEngine: "njk"`). Any literal `{{`, `{%` or `{#` in prose or in a code block must be wrapped in `{% raw %}…{% endraw %}`, or the build fails or eats the text.
- Diagrams go in `src/_includes/diagrams/<translationKey>/<name>.njk` and are used in the article with `{% diagram "<name>" %}`. Inside a `<figure>`, keep the shortcode on the line right after `<figure>` with no blank line around it, otherwise Markdown wraps the SVG in a `<p>`:

  ```html
  <figure>
  {% diagram "flow" %}
  <figcaption>A message through one relay.</figcaption>
  </figure>
  ```

- SVG ids in a diagram (markers, gradients, `aria-labelledby` targets) are fixed strings, and the build fails on a duplicate id. Use at most one diagram with ids per page, or prefix each diagram's ids with its name.
- `h2` and `h3` get an id from their text at build time, so `#section-name` links to a section.
- A published article needs a cover: its own, or `cover: default` in its front matter (see Covers). The tests name an article that has neither.
- Open Graph images are generated with [scripts/og-image.html](scripts/og-image.html), see its header comment for the command.
- The style guides ([EN](src/en/blog/style-guide.md), [FR](src/fr/blog/guide-de-style.md)) cover the voice and format.

## Covers

Each article has a cover: a sky scene that states the article's one idea, shared by its two languages. It plays under the article's title, with its key and a Pause button, and shows as a still image wherever the article is listed. The rules of a cover (what it may show, how it ends, when Blanche may appear) are in [design/DESIGN.md](design/DESIGN.md), under "Scenes" and "Covers".

A cover is a description, `covers/<translationKey>.json`, and what the foundation's cover tool draws from it into `covers/dist/`: the live fragment in each language and the Paper and Ink stills. The tool lives in NakoCorp's Barking-Cloud repository. To write an article with its cover:

1. Write the article in both languages, with the same `translationKey`.
2. Read "Scenes" and "Covers" in [design/DESIGN.md](design/DESIGN.md), then write `covers/<translationKey>.json` in your clone of this repository.
3. From a Barking-Cloud checkout on `main`, draw it: `node design/scripts/covers.mjs <path to this clone>`. The tool refuses a description that breaks a rule and says why; fix it and draw again.
4. Check it by eye: `npm run serve`, then open the article and the blog list in both themes, on a phone-sized window (320 px) and a desktop one (1280 px), and once more with reduced motion turned on, where the cover shows its last picture.
5. Open one pull request with the article, its description and the redrawn `covers/dist/`.

Without access to Barking-Cloud you can still publish an article: put `cover: default` in the front matter of both languages and add no description. The article takes the default cover, a quiet sky, until a maintainer draws one for it. `npm test` fails when a description in `covers/` has not been drawn, or was drawn with another copy of `design/`, and its message names the command that repairs it.

## Deployment

[.github/workflows/pages.yml](.github/workflows/pages.yml) runs on every pull request, every push to `main` and on manual dispatch. It installs dependencies with `npm ci`, runs `npm test`, and builds the site. On `main` only, it then publishes `_site/` to GitHub Pages (**Settings → Pages → Source: GitHub Actions**, custom domain `www.nakocorp.com`).

## Moderation

[/en/moderation/](src/en/moderation/index.njk) explains how NakoCorp excludes a Barking identity, and `/moderation/bulletin.json` publishes the list the Barking app and relays read. The source is [moderation/exclusions.json](moderation/exclusions.json); [lib/moderation.js](lib/moderation.js) checks it, signs it and verifies the result against the keys built into Barking.

- **Exclude an identity.** Open the report with `barking report open report.txt --key moderation.key`. It prints the line to add, `{ "id": "…", "since": "YYYY-MM-DD" }`. Add it to `exclusions` in id order, raise `counters.reports` and the report's category in `counters.by_category`, and open a pull request. The bulletin changes at the deployment that follows the merge.
- **Lift an exclusion.** Remove its line, raise `counters.lifted`, and open a pull request.
- **Answer an appeal.** `barking appeal verify appeal.txt` prints the identity the appeal proves. Compare it with the excluded entry before you lift anything.
- **Signing.** The deployment signs the bulletin with the `MODERATION_BULLETIN_KEY` secret of the `github-pages` environment, in a job of its own that installs no dependency. A build without the secret, such as a pull request, publishes no bulletin, and a bulletin that does not verify fails the build. `node scripts/sign-bulletin.js --payload` prints what would be signed.
- **The bulletin key is lost or stolen.** Add its key id, `43d9b95e045eff10`, to `retired_keys` in `moderation/exclusions.json`, then sign with the reserve key, offline:

  ```sh
  node scripts/sign-bulletin.js --payload > payload.json
  barking bulletin sign-reserve --key reserve.key --payload payload.json --out moderation/bulletin.reserve.json
  ```

  Commit `moderation/bulletin.reserve.json` and delete the secret. A committed reserve bulletin takes precedence over signing, and it expires 72 hours after it was signed, so sign one again before then until Barking ships a new bulletin key.

## Relay list

`/relays/list.json` is the signed list of Barking relays. The Barking app reads it only when no relay answers, and relays pass it on. It is signed by hand with a key kept offline: this repository and its workflows never hold that key.

A list is valid 90 days. To renew it, sign a new one as [Barking's release guide](https://github.com/NaKoCorp/Barking/blob/main/docs/RELEASING.md) says, with a `seq` one above the current one, replace [relays/list.json](relays/list.json) without editing it, and open a pull request. `npm test` checks its signature. It does not check its end date, so an expired list never blocks a deployment.

## Contributing

`main` is production: every merge deploys www.nakocorp.com. Nobody pushes to it directly.

1. Create a branch from an up-to-date `main`: `feature/<name>`, `fix/<name>`, or `blog/<slug>` for an article.
2. Push it and open a pull request against `main`.
3. Merge once the `build` check passes. The branch is deleted after the merge.

A ruleset protects `main`: changes only through a pull request, the `build` check must pass, the branch must be up to date, no force push and no deletion.

## License

MIT, see [LICENSE](LICENSE), except the art under `design/art/` and the covers under `covers/`, which are AGPL-3.0-only (see Design).
