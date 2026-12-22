import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import matter from "gray-matter";
import { withSite } from "./helpers/site.js";
import { labels } from "../lib/i18n.js";
import { coverKeyOf } from "../lib/design.js";

// A published pair that asks for the default cover by its front matter.
const marked = (title) =>
  `---\ntitle: ${title}\ndescription: d\ndate: 2026-01-02\ntranslationKey: marked-default\ncover: default\ntags: []\nbarking: false\n---\nBody ${title}\n`;
const FIXTURES = { "en/blog/marked.md": marked("Marked"), "fr/blog/marque.md": marked("Marque") };

// One draft build of src/ (the style guide shows) with the marked pair:
// every article page and both indexes, with the front matter each page came from.
let built;
function site() {
  built ??= new Promise((resolve, reject) => {
    withSite(
      FIXTURES,
      async (out, input) => {
        const articles = [];
        for (const lang of ["en", "fr"]) {
          const dir = join(input, lang, "blog");
          for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md"))) {
            const { data } = matter(await readFile(join(dir, file), "utf8"));
            const slug = file.replace(/\.md$/, "");
            const html = await readFile(join(out, lang, "blog", slug, "index.html"), "utf8");
            articles.push({ lang, slug, data, html, url: `/${lang}/blog/${slug}/` });
          }
        }
        const index = {};
        for (const lang of ["en", "fr"]) index[lang] = await readFile(join(out, lang, "blog", "index.html"), "utf8");
        resolve({ articles, index });
      },
      { drafts: true },
    ).catch(reject);
  });
  return built;
}

// The whole element that opens at `start` (a tag of `name`), nesting counted.
function element(html, start, name) {
  const tag = new RegExp(`<(/?)${name}\\b[^>]*>`, "g");
  tag.lastIndex = start;
  let depth = 0;
  for (let m; (m = tag.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  throw new Error(`<${name}> at ${start} never closes`);
}
// Every element of `name` whose opening tag matches `open`.
function all(html, name, open) {
  const found = [];
  const re = new RegExp(`<${name}\\b[^>]*>`, "g");
  for (let m; (m = re.exec(html)); ) if (open.test(m[0])) found.push({ start: m.index, html: element(html, m.index, name) });
  return found;
}
const figures = (html) => all(html, "figure", /class="sky-figure"/);
// The <svg> elements, and the <div> elements, whose opening tag matches `open`.
const svgs = (html, open) => all(html, "svg", open).map((s) => s.html);
const divs = (html, open) => all(html, "div", open);
// Whether the position `at` of the page sits inside an <a>.
const inLink = (html, at) => {
  const before = html.slice(0, at);
  return (before.match(/<a\b/g) ?? []).length !== (before.match(/<\/a>/g) ?? []).length;
};
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const description = async (key) => JSON.parse(await readFile(join("covers", `${key}.json`), "utf8"));

test("an article page holds one live cover: a figure named and described in the page's language, with a key when its scene draws a shape", async () => {
  const { articles } = await site();
  assert.ok(articles.length >= 30, `${articles.length} articles`);
  for (const { lang, url, data, html } of articles) {
    const scenes = figures(html);
    assert.equal(scenes.length, 1, `${url}: ${scenes.length} live scenes`);
    const [figure] = scenes;
    const key = coverKeyOf(data.translationKey, data.cover);
    // Under the title block, in its own div, and no longer hidden.
    const cover = /<div class="article-cover">\s*<figure class="sky-figure"/.exec(html);
    assert.ok(cover, `${url}: the figure is not the article cover`);
    assert.ok(cover.index > html.indexOf("</h1>") && cover.index > html.indexOf('class="article-meta"'), `${url}: the cover is above the title block`);
    assert.ok(cover.index < html.indexOf('<div class="prose">'), `${url}: the cover is below the body`);
    assert.doesNotMatch(html.slice(html.indexOf('<header class="article-hero"'), figure.start), /aria-hidden="true"[^>]*>\s*(<[^>]+>\s*)*<figure/, url);
    assert.ok(!/aria-hidden/.test(/<div class="article-cover"[^>]*>/.exec(html)[0]), url);
    // Named and described in the page's language, by the cover's own words.
    const words = await description(key);
    assert.match(figure.html, new RegExp(`^<figure class="sky-figure" data-sky="cover-${key}-${lang}"[^>]* lang="${lang}"`), url);
    for (const svg of svgs(figure.html, /class="sky-svg"/)) {
      assert.match(svg, /role="img"/, url);
      const title = /aria-labelledby="([^"]+)"/.exec(svg)[1];
      const desc = /aria-describedby="([^"]+)"/.exec(svg)[1];
      assert.equal(new RegExp(`<title id="${title}">([^<]*)</title>`).exec(svg)?.[1], words.title[lang], url);
      assert.equal(new RegExp(`<desc id="${desc}">([^<]*)</desc>`).exec(svg)?.[1], words.desc[lang], url);
    }
    // A key, named, when the scene draws a shape; none for stars only.
    const keyList = /<ul class="sky-key" role="list" aria-label="([^"]+)">/.exec(figure.html);
    if (words.key.length) assert.ok(keyList, `${url}: no key`);
    else assert.equal(keyList, null, `${url}: a key for a scene of stars`);
  }
});
test("the index holds one live cover, the latest article's, outside every link; the card's link wraps its title only", async () => {
  const { articles, index } = await site();
  for (const lang of ["en", "fr"]) {
    const html = index[lang];
    const scenes = figures(html);
    assert.equal(scenes.length, 1, `${lang}: ${scenes.length} live scenes`);
    const [figure] = scenes;
    assert.ok(!inLink(html, figure.start), `${lang}: the cover sits inside a link`);
    // The card holds the cover beside its text, and the text's one link.
    const card = divs(html, /data-index-feature/);
    assert.equal(card.length, 1, lang);
    assert.ok(card[0].html.includes(figure.html), `${lang}: the cover is not in the card`);
    const link = /<h2[^>]*><a class="feature-link" href="([^"]+)">([^<]*)<\/a><\/h2>/.exec(card[0].html);
    assert.ok(link, `${lang}: the card's link wraps more than its title`);
    assert.equal((card[0].html.match(/<a\b/g) ?? []).length, 1, `${lang}: one link in the card`);
    // The lead's title comes before its cover, in reading order as on
    // screen: the cover is under the title, as on the article.
    const at = (re) => re.exec(card[0].html)?.index ?? -1;
    assert.ok(at(/<h2\b/) >= 0 && at(/<h2\b/) < at(/<figure class="sky-figure"/), `${lang}: the cover comes before the title`);
    assert.ok(at(/class="feature-desc"/) < at(/<figure class="sky-figure"/), `${lang}: the cover comes before the excerpt`);
    const lead = articles.find((a) => a.url === link[1]);
    assert.equal(link[2], lead.data.title);
    assert.match(figure.html, new RegExp(`^<figure class="sky-figure" data-sky="cover-${coverKeyOf(lead.data.translationKey, lead.data.cover)}-${lang}"`));
  }
});
test("every list entry holds a still for Paper and one for Ink, alt empty, lazy, sized; no list entry holds a live scene", async () => {
  const { articles, index } = await site();
  for (const lang of ["en", "fr"]) {
    const entries = all(index[lang], "li", /class="post-item"/);
    assert.equal(entries.length, articles.filter((a) => a.lang === lang).length, lang);
    for (const { html } of entries) {
      const href = /<h3[^>]*><a href="([^"]+)">/.exec(html)[1];
      const { data } = articles.find((a) => a.url === href);
      const key = coverKeyOf(data.translationKey, data.cover);
      const thumb = new RegExp(
        `<a class="post-thumb" href="${href}" tabindex="-1" aria-hidden="true"><picture>` +
          `<source srcset="/assets/covers/${key}\\.still-ink\\.svg" media="\\(prefers-color-scheme: dark\\)" data-theme-dark(?:="")?>` +
          `<img src="/assets/covers/${key}\\.still-paper\\.svg" alt="" loading="lazy" width="(\\d+)" height="(\\d+)"></picture></a>`,
      ).exec(html);
      assert.ok(thumb, `${lang} ${href}: ${html.slice(0, 400)}`);
      // The still's own size, or half of it: never a size between.
      assert.ok(["288x164", "144x82"].includes(`${thumb[1]}x${thumb[2]}`), `${href}: ${thumb[1]} × ${thumb[2]}`);
      assert.doesNotMatch(html, /sky-figure|sky-svg/, `${href}: a live scene in the list`);
    }
  }
});

test("a list entry's only id is its heading's, none of the card's ids is in the list, and every id of the index is unique", async () => {
  const { index } = await site();
  for (const lang of ["en", "fr"]) {
    const html = index[lang];
    const card = ids(divs(html, /data-index-feature/)[0].html);
    assert.ok(card.length > 1, `${lang}: the card's cover has no ids`);
    const entries = all(html, "li", /class="post-item"/);
    assert.ok(entries.length > 0, lang);
    for (const entry of entries) {
      // The heading's anchor, written by the build; the still adds none.
      const heading = /<h3 id="([^"]+)"/.exec(entry.html)?.[1];
      assert.deepEqual(ids(entry.html), heading ? [heading] : [], `${lang}: an id in a list entry beside its heading's`);
      assert.ok(!card.includes(heading), `${lang}: the card and an entry share ${heading}`);
    }
    const every = ids(html);
    assert.equal(new Set(every).size, every.length, `${lang}: an id twice`);
  }
});

test("a meta line's separator stays with the item it introduces, so a wrap never leaves it alone", async () => {
  const { articles, index } = await site();
  const pages = [...articles.map((a) => [a.url, a.html]), ["/en/blog/", index.en], ["/fr/blog/", index.fr]];
  for (const [url, html] of pages) {
    const metas = [...html.matchAll(/<p class="(?:article|index)-meta">[\s\S]*?<\/p>/g)].map((m) => m[0]);
    assert.ok(metas.length > 0, url);
    for (const meta of metas) {
      const dots = (meta.match(/<span aria-hidden="true">·<\/span>/g) ?? []).length;
      const kept = (meta.match(/<span class="(?:meta-part|read-mark)"[^>]*><span aria-hidden="true">·<\/span>/g) ?? []).length;
      assert.equal(kept, dots, `${url}: a separator on its own in ${meta.slice(0, 300)}`);
    }
  }
});

test("the no-result tile exists once, hidden, with a still, a sentence and a button, in both languages", async () => {
  const { index } = await site();
  for (const lang of ["en", "fr"]) {
    const tiles = divs(index[lang], /data-index-empty/);
    assert.equal(tiles.length, 1, lang);
    const [{ html }] = tiles;
    assert.match(html, /^<div [^>]*\shidden(?:="")?[\s>]/, `${lang}: the tile shows without a script`);
    assert.match(
      html,
      /<picture><source srcset="\/assets\/design\/stills\/quiet\.still-ink\.svg" media="\(prefers-color-scheme: dark\)" data-theme-dark(?:="")?><img src="\/assets\/design\/stills\/quiet\.still-paper\.svg" alt="" loading="lazy" width="288" height="164"><\/picture>/,
      lang,
    );
    assert.equal((html.match(/<p\b/g) ?? []).length, 1, lang);
    assert.ok(html.includes(`<p>${labels[lang].noMatch}</p>`), lang);
    assert.match(html, new RegExp(`<button type="button" class="[^"]*" data-index-clear(?:="")?>${labels[lang].clearSearch}</button>`), lang);
    assert.equal((html.match(/<(button|a)\b/g) ?? []).length, 1, `${lang}: one action`);
    // One sentence, said in each language, no em dash.
    for (const text of [labels[lang].noMatch, labels[lang].clearSearch]) assert.doesNotMatch(text, /—/);
    assert.equal(labels[lang].noMatch.split(/[.!?](\s|$)/).filter((s) => s && s.trim()).length, 1, labels[lang].noMatch);
  }
});

test("a draft and an article marked cover: default show the default cover", async () => {
  const { articles, index } = await site();
  const pick = (url) => articles.find((a) => a.url === url);
  for (const [url, why] of [
    ["/en/blog/style-guide/", "a draft"],
    ["/fr/blog/guide-de-style/", "a draft"],
    ["/en/blog/marked/", "cover: default"],
    ["/fr/blog/marque/", "cover: default"],
  ]) {
    const { lang, html } = pick(url);
    assert.match(figures(html)[0].html, new RegExp(`^<figure class="sky-figure" data-sky="cover-default-${lang}"`), `${url} (${why})`);
    const entry = all(index[lang], "li", /class="post-item"/).find((e) => new RegExp(`<h3[^>]*><a href="${url}">`).test(e.html));
    assert.match(entry.html, /\/assets\/covers\/default\.still-paper\.svg/, url);
  }
  // The front matter wins over a description of the article's own.
  assert.equal(coverKeyOf("default", "default"), "default");
  assert.equal(coverKeyOf("no-description-yet", undefined), "default");
});

// Every article of src/, each with its file and its front matter.
async function sources() {
  const found = [];
  for (const lang of ["en", "fr"]) {
    const dir = join("src", lang, "blog");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
      const { data } = matter(await readFile(join(dir, file), "utf8"));
      found.push({ file: join(dir, file), data });
    }
  }
  return found;
}

test("every published article has a cover of its own or says cover: default; the test names the ones that do not", async () => {
  const articles = await sources();
  assert.ok(articles.length >= 28, `${articles.length} articles`);
  const without = articles
    .filter(({ data }) => !data.draft && data.cover !== "default") // a draft is any truthy draft, as lib/blog-data.js reads it
    .filter(({ data }) => coverKeyOf(data.translationKey, data.cover) !== data.translationKey)
    .map(({ file, data }) => `${file} (translationKey ${data.translationKey}): no covers/${data.translationKey}.json`);
  assert.deepEqual(
    without,
    [],
    `published without a cover; write its covers/<translationKey>.json and draw it, or say cover: default:\n${without.join("\n")}`,
  );
});

test("no description in covers/ is without an article, default apart", async () => {
  const keys = new Set((await sources()).map(({ data }) => data.translationKey));
  const orphans = (await readdir("covers"))
    .filter((f) => f.endsWith(".json") && f !== "default.json")
    .sort()
    .filter((f) => !keys.has(f.replace(/\.json$/, "")))
    .map((f) => `covers/${f}: no article has the translationKey ${f.replace(/\.json$/, "")}`);
  assert.deepEqual(orphans, [], `a description without an article:\n${orphans.join("\n")}`);
});

test("blog.css holds no --cover- token and no cover keyframes; no template includes covers/; icons.test.js no longer excepts svg.cover-art", async () => {
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  assert.doesNotMatch(css, /--cover-/);
  assert.doesNotMatch(css, /\.cover-|cover-art/);
  // Every keyframes left is played by a rule of the same file: none is dead.
  for (const [, name] of css.matchAll(/@keyframes ([\w-]+)/g))
    assert.match(css, new RegExp(`animation(-name)?:[^;}]*\\b${name}\\b`), `@keyframes ${name} is played by nothing`);
  assert.ok(!existsSync("src/_includes/covers"), "src/_includes/covers/ is still there");
  const templates = (await readdir("src", { recursive: true })).filter((f) => /\.(njk|md|html)$/.test(f));
  for (const file of templates) assert.doesNotMatch(await readFile(join("src", file), "utf8"), /covers\/|coverInclude/, file);
  assert.doesNotMatch(await readFile("eleventy.config.js", "utf8"), /coverInclude/);
  assert.doesNotMatch(await readFile("tests/icons.test.js", "utf8"), /cover-art|COVER_ART/);
});
