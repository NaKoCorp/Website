import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";
import { servedSource } from "../eleventy.config.js";

// A plain page that asks for a scene, beside the docs home: the layout loads
// the sky because the page asked for one, whatever the page is.
const PROBE = `---\nlayout: layouts/base.njk\nlang: en\ntitle: Probe\npermalink: /sky-probe/\neleventyExcludeFromCollections: true\n---\n<p>Before.</p>\n{% sky "quiet", "en" %}\n<p>After.</p>\n`;

// One build of src/ with the docs fixture and the probe, shared by every test.
let built;
function site() {
  built ??= new Promise((resolve, reject) => {
    const previous = process.env.BARKING_DOCS_DIR;
    process.env.BARKING_DOCS_DIR = "tests/fixtures/docs";
    withSite({ "sky-probe.njk": PROBE }, async (out) => {
      const pages = {};
      for (const p of ["en/docs", "fr/docs", "en/docs/0.10", "en/docs/cli/sync", "en/blog", "en/privacy", "en/sponsor", "sky-probe"]) {
        const file = join(out, p, "index.html");
        if (existsSync(file)) pages[p] = await readFile(file, "utf8");
      }
      resolve(pages);
    })
      .catch(reject)
      .finally(() => {
        if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
        else process.env.BARKING_DOCS_DIR = previous;
      });
  });
  return built;
}

const SKY_CSS = /<link rel="stylesheet" href="\/assets\/design\/sky\.css">/;
const SKY_JS = /<script type="module" src="\/assets\/design\/sky\.js"><\/script>/;
const head = (html) => html.slice(html.indexOf("<head>"), html.indexOf("</head>"));

// Every live scene of a page: its whole <figure class="sky-figure">, where it starts and ends.
function scenes(html) {
  const found = [];
  const open = /<figure class="sky-figure"/g;
  for (let m; (m = open.exec(html)); ) {
    let depth = 0;
    const tag = /<(\/?)figure\b/g;
    tag.lastIndex = m.index;
    for (let t; (t = tag.exec(html)); ) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        const end = t.index + "</figure>".length;
        found.push({ start: m.index, end, html: html.slice(m.index, end) });
        break;
      }
    }
  }
  return found;
}

test("a page without a scene loads neither sky.css nor sky.js", async () => {
  const pages = await site();
  for (const p of ["en/docs/cli/sync", "en/blog", "en/privacy", "en/sponsor"]) {
    assert.ok(pages[p], `missing ${p}`);
    assert.equal(scenes(pages[p]).length, 0, `${p} holds no scene yet`);
    assert.doesNotMatch(pages[p], /sky\.css/, p);
    assert.doesNotMatch(pages[p], /sky\.js/, p);
  }
  // And a page that holds one loads both: the layout follows what the page asked.
  for (const p of ["en/docs", "fr/docs", "en/docs/0.10", "sky-probe"]) {
    assert.ok(pages[p], `missing ${p}`);
    assert.match(head(pages[p]), SKY_CSS, p);
    assert.match(pages[p], SKY_JS, p);
  }
});

test("sky.js is loaded as a module, after the fragment, from this site", async () => {
  const pages = await site();
  for (const p of ["en/docs", "fr/docs", "sky-probe"]) {
    const html = pages[p];
    const all = scenes(html);
    assert.ok(all.length > 0, p);
    const script = SKY_JS.exec(html);
    assert.ok(script, p);
    assert.equal(html.match(/sky\.js/g).length, 1, `${p} loads sky.js once`);
    assert.ok(script.index > all.at(-1).end, `${p}: sky.js after the last fragment`);
    // sky.css after the token file, whose custom properties it uses.
    assert.ok(head(html).indexOf("/assets/design/sky.css") > head(html).indexOf("/assets/design/tokens.css"), p);
  }
  // Both are files the real build serves from the foundation's copy.
  assert.equal(servedSource("/assets/design/sky.js"), "design/web/sky.js");
  assert.equal(servedSource("/assets/design/sky.css"), "design/web/sky.css");
});

test("the scene is not inside a link and holds nothing focusable", async () => {
  const pages = await site();
  for (const p of ["en/docs", "fr/docs", "sky-probe"]) {
    const html = pages[p];
    assert.ok(scenes(html).length > 0, `${p} holds a scene`);
    for (const scene of scenes(html)) {
      const before = html.slice(0, scene.start);
      const opened = (before.match(/<a\b/g) ?? []).length;
      const closed = (before.match(/<\/a>/g) ?? []).length;
      assert.equal(opened, closed, `${p}: a scene inside a link`);
      assert.doesNotMatch(scene.html, /<(a|button|input|select|textarea|details|summary|iframe)\b|\stabindex=|\scontenteditable|\shref=/, p);
    }
  }
});

test("the Pause control's place is reserved where it will come: a rule in chrome.css on .sky-figure inside @media (scripting: enabled) and (prefers-reduced-motion: no-preference)", async () => {
  const css = await readFile("src/assets/blog/chrome.css", "utf8");
  const at = css.indexOf("@media (scripting: enabled) and (prefers-reduced-motion: no-preference) {");
  assert.ok(at >= 0, "the media query");
  // The block of that query, to its matching brace.
  let depth = 0;
  let end = at;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const block = css.slice(at, end);
  assert.match(block, /\.sky-figure[^{]*\{[^}]*padding-block-end:/, "the reserved band, on the figure");
  // The control takes the band's place: once it is there, the band goes.
  assert.match(block, /\.sky-figure[^{]*:has\(> \.sky-pause\) \{ padding-block-end: 0; \}/, "the band gives way to the control");
  // Outside that query nothing reserves a band: no empty space without a
  // script or under reduced motion, where no control comes.
  const outside = css.slice(0, at) + css.slice(end);
  assert.doesNotMatch(outside, /\.sky-figure[^{]*\{[^}]*padding-block-end:/);
});
