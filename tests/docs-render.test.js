import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocsMarkdown, pageHeadings, renderDocBody } from "../lib/docs-render.js";
import { urlFor } from "../lib/docs.js";
import { iconSvg } from "../lib/design.js";

const EXISTING = new Set(["start", "cli", "cli/sync"]);

const ctx = (extra = {}) => ({
  md: createDocsMarkdown(),
  figure: (name) => `[figure ${name}]`,
  pageExists: (version, lang, path) => EXISTING.has(path),
  fileExists: () => false,
  repo: "NaKoCorp/Barking",
  assetBase: "/docs-assets/0.11",
  urlFor,
  ...extra,
});

const page = (body, over = {}) => ({
  version: "0.11",
  release: "0.11.2",
  latest: true,
  lang: "en",
  path: "start",
  section: "start",
  title: "Start",
  description: "d",
  body,
  sourcePath: "docs/en/start/index.md",
  ...over,
});

const render = (body, over, extra) => renderDocBody(page(body, over), ctx(extra));

test("page links resolve against the source file", () => {
  assert.match(render("[x](../cli/sync.md#opt)"), /href="\/en\/docs\/cli\/sync\/#opt"/);
  assert.match(render("[x](../cli/index.md)"), /href="\/en\/docs\/cli\/"/);
  assert.match(
    render("[x](../cli/sync.md)", { latest: false }),
    /href="\/en\/docs\/0\.11\/cli\/sync\/"/,
  );
});

test("external and in-page links are untouched", () => {
  const html = render("[a](https://example.com) [b](#top)");
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /href="#top"/);
});

test("a link to a missing page throws, naming source and target", () => {
  assert.throws(
    () => render("[x](../cli/nope.md)"),
    (e) => e.message.includes("docs 0.11 en/start") && e.message.includes("../cli/nope.md"),
  );
});

test("a link outside docs/<lang> points at the repository tag", () => {
  assert.match(
    render("[c](../../../deploy/compose.yaml) [s](../../../SECURITY.md#x)"),
    /href="https:\/\/github.com\/NaKoCorp\/Barking\/blob\/v0\.11\.2\/deploy\/compose\.yaml".*blob\/v0\.11\.2\/SECURITY\.md#x"/,
  );
});

test("a figure comment renders the figure; an unknown one throws", () => {
  assert.match(
    render("a\n\n<!-- figure: sync-cycle -->\n\nb"),
    /<figure class="docs-figure" aria-labelledby="sync-cycle-title">\[figure sync-cycle\]<\/figure>/,
  );
  assert.throws(
    () => render("<!-- figure: x -->", { path: "cli/sync", sourcePath: "docs/en/cli/sync.md" }, { figure: () => null }),
    /^Error: docs 0\.11 en\/cli\/sync: unknown figure x$/,
  );
});

test("other HTML comments stay comments", () => {
  assert.match(render("<!-- note -->"), /<!-- note -->/);
  assert.match(render("text <!-- inline note --> more"), /<!-- inline note -->/);
});

test("raw HTML throws, as a block or inline, naming the page", () => {
  const where = { path: "cli/sync", sourcePath: "docs/en/cli/sync.md" };
  for (const body of [
    "<div>hi</div>",
    "<details>\n<summary>x</summary>\n\ny\n\n</details>",
    "a <b>bold</b> word",
    "a <span class=x>word</span>",
    "<!-- note --> <script>x</script>",
  ]) {
    assert.throws(() => render(body, where), /^Error: docs 0\.11 en\/cli\/sync: raw HTML is not allowed$/, body);
  }
});

test("HTML in code is code, not raw HTML", () => {
  assert.match(render("`<div>`\n\n```html\n<div>x</div>\n```"), /&lt;div&gt;/);
});

test("a screenshot with a dark twin becomes a picture in figure.shot, in place of its paragraph", () => {
  const html = render("![Contacts](../../assets/screens/contacts-light.png)", {}, {
    fileExists: (v, p) => p === "docs/assets/screens/contacts-dark.png",
  });
  assert.match(
    html,
    /^<figure class="shot"><picture><source data-theme-dark srcset="\/docs-assets\/0\.11\/screens\/contacts-dark\.png" media="\(prefers-color-scheme: dark\)"><img src="\/docs-assets\/0\.11\/screens\/contacts-light\.png" alt="Contacts" loading="lazy"[^>]*><\/picture><\/figure>\n?$/,
  );
  // Within a sentence it stays a picture: a figure cannot sit inside a paragraph.
  const inline = render("See ![Contacts](../../assets/screens/contacts-light.png) here.", {}, {
    fileExists: (v, p) => p === "docs/assets/screens/contacts-dark.png",
  });
  assert.match(inline, /^<p>See <picture>[\s\S]*<\/picture> here\.<\/p>/);
  assert.doesNotMatch(inline, /figure/);
});

test("a screenshot without a dark twin is a plain image", () => {
  const html = render("![Contacts](../../assets/screens/contacts-light.png)");
  assert.doesNotMatch(html, /picture/);
  assert.match(html, /<img src="\/docs-assets\/0\.11\/screens\/contacts-light\.png" alt="Contacts"/);
});

// The title of a callout: the pixel icon of its kind, then its word.
const titled = (kind, word) => new RegExp(`<p class="callout-title">${iconSvg(kind, 12).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${word}</p>`);

test("callouts carry a translated title, beside the icon of their kind", () => {
  const html = render("> [!WARNING]\n> careful *now*");
  assert.match(html, /<aside class="callout callout-warning">\s*<p class="callout-title"><svg class="icon"[^>]*>[\s\S]*?<\/svg>Warning<\/p>\s*<p>careful <em>now<\/em><\/p>\s*<\/aside>/);
  assert.match(html, titled("warning", "Warning"));
  assert.match(render("> [!WARNING]\n> x", { lang: "fr" }), titled("warning", "Attention"));
  assert.match(render("> [!IMPORTANT]\n> x"), titled("warning", "Important"));
  assert.match(render("> [!TIP]\n> x", { lang: "fr" }), titled("eye", "Astuce"));
  assert.match(render("> [!TIP]\n> x"), /callout-tip">\s*<p class="callout-title"><svg/);
  assert.match(render("> [!NOTE]\n> x"), titled("eye", "Note"));
});

test("a callout with a marker alone and several paragraphs", () => {
  const html = render("> [!NOTE]\n>\n> one\n>\n> two");
  assert.match(html, /<p class="callout-title"><svg[\s\S]*?<\/svg>Note<\/p>\s*<p>one<\/p>\s*<p>two<\/p>\s*<\/aside>/);
  assert.doesNotMatch(html, /<p><\/p>/);
});

test("a plain blockquote stays a blockquote", () => {
  assert.match(render("> hello"), /<blockquote>/);
});

test("an ordered list of bold leads is a list of steps", () => {
  const html = render("1. **Install**\n\n   ```sh\n   npm i\n   ```\n\n2. **Run** it\n");
  // role="list": Safari drops the semantics of a list without markers.
  assert.match(html, /<ol class="steps" role="list">/);
  assert.match(html, /npm<\/span> i/);
  assert.doesNotMatch(render("1. one\n2. **two**\n"), /steps/);
  assert.doesNotMatch(render("- **a**\n- **b**\n"), /steps/);
});

test("shell blocks get a header and keep Go templates literal", () => {
  const html = render("```sh\nbarking status --format '{{ .Status }}'\n```");
  assert.match(html, /^<div class="code-block" data-copy><div class="code-head"><span>\/\/ shell<\/span><\/div><pre/);
  assert.ok(html.includes("{{ .Status }}"));
  assert.doesNotMatch(render("```yaml\na: 1\n```"), /code-block/);
});

test("a multi-line shell block keeps its line breaks (what the copy button copies)", () => {
  const html = render("```sh\ndocker compose pull\ndocker compose up -d\n```");
  assert.doesNotMatch(html, /<br>/);
  const code = /<code[^>]*>([\s\S]*?)<\/code>/.exec(html)[1].replace(/<[^>]*>/g, "");
  assert.equal(code, "docker compose pull\ndocker compose up -d");
});

test("code in unknown languages is escaped", () => {
  assert.match(render("```toml-x\n<b>\n```"), /&lt;b&gt;/);
});

test("headings get GitHub-style ids that match anchors", () => {
  const html = render("## Syncing\n\n### barking sync\n\n### `barking sync`\n\n## Café & thé");
  assert.match(html, /<h3 id="barking-sync">/);
  assert.match(html, /<h3 id="barking-sync-1">/);
  assert.match(html, /<h2 id="café--thé">/);
});

test("a heading links to itself, unless it holds a link", () => {
  const html = render("## Run `barking`\n\n### [Docs](https://example.com)");
  assert.match(html, /<h2 id="run-barking"><a class="heading-link" href="#run-barking">Run <code>barking<\/code><\/a><\/h2>/);
  assert.match(html, /<h3 id="docs"><a href="https:\/\/example.com">Docs<\/a><\/h3>/);
});

test("a figure comment inside a code block stays code", () => {
  const html = render("```text\n<!-- figure: concepts-map -->\n```", {}, {
    figure: () => {
      throw new Error("figure must not be called");
    },
  });
  assert.doesNotMatch(html, /docs-figure/);
  assert.match(html, /&lt;!-- figure/);
});

test("pageHeadings lists the h2 of a rendered body, inline markup dropped", () => {
  const html = render("## Install `barking`\n\ntext\n\n### Deeper\n\n## Q &amp; A\n\n```sh\n## not a heading\n```\n");
  assert.deepEqual(pageHeadings(html), [
    { id: "install-barking", text: "Install barking" },
    { id: "q--a", text: "Q &amp; A" },
  ]);
  assert.deepEqual(pageHeadings("<p>none</p>"), []);
});

test("a table is wrapped in a scroll container", () => {
  const html = renderDocBody(page("| a | b |\n|---|---|\n| 1 | 2 |"), ctx());
  assert.match(html, /^<div class="docs-table"><table>[\s\S]*<\/table>\n<\/div>/);
});

test("a screenshot gets the width and height ctx.imageSize reads", () => {
  const html = render("![Contacts](../../assets/screens/contacts-light.png)", {}, {
    imageSize: (v, p) => (p === "docs/assets/screens/contacts-light.png" ? { width: 603, height: 1311 } : null),
  });
  assert.match(html, /<img src="[^"]+" alt="Contacts" width="603" height="1311" loading="lazy"/);
});
