import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import home from "../src/_data/home.js";

const SITE = "https://www.nakocorp.com";

// One build of src/, with the docs fixture so the nav and footer link the docs.
let built;
function pages() {
  built ??= (async () => {
    const previous = process.env.BARKING_DOCS_DIR;
    process.env.BARKING_DOCS_DIR = "tests/fixtures/docs";
    try {
      const out = await buildSite();
      const read = (p) => readFile(join(out, p), "utf8");
      return { out, en: await read("index.html"), fr: await read("fr/index.html") };
    } finally {
      if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
      else process.env.BARKING_DOCS_DIR = previous;
    }
  })();
  return built;
}

const head = (html) => html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
const nav = (html) => /<header class="site-nav">[\s\S]*?<\/header>/.exec(html)[0];
const main = (html) => /<main[\s\S]*<\/main>/.exec(html)[0];

test("the homepage is built in English at / and in French at /fr/, with its assets", async () => {
  const { out, en, fr } = await pages();
  assert.match(en, /<html lang="en">/);
  assert.match(fr, /<html lang="fr">/);
  for (const f of ["CNAME", "assets/css/site.css", "assets/js/site.js", "assets/nakocorp-logo.svg"])
    assert.ok(existsSync(join(out, f)), f);
  assert.equal((await readFile(join(out, "CNAME"), "utf8")).trim(), "www.nakocorp.com");
  for (const html of [en, fr]) {
    assert.match(head(html), /<link rel="stylesheet" href="\/assets\/css\/site.css">/);
    assert.match(head(html), /<script src="\/assets\/js\/site.js" defer(="")?><\/script>/);
    // The strings are in the HTML: no client-side translation left.
    assert.doesNotMatch(html, /data-i18n|data-lang-btn|data-href-fr/);
  }
  // Same markup, each language's strings.
  assert.ok(main(en).includes(home.en.hero_cta_primary));
  assert.ok(main(fr).includes(home.fr.hero_cta_primary));
  assert.ok(!main(fr).includes(home.en.why_p));
  assert.equal(main(en).match(/<section/g).length, main(fr).match(/<section/g).length);
});

test("each homepage names its language, canonical URL, alternates and share image", async () => {
  const { en, fr } = await pages();
  for (const [html, lang, url, locale] of [[en, "en", "/", "en_US"], [fr, "fr", "/fr/", "fr_FR"]]) {
    const h = head(html);
    assert.match(h, new RegExp(`<title>${home[lang].meta_title} · NakoCorp</title>`));
    assert.match(h, new RegExp(`<link rel="canonical" href="${SITE}${url}">`));
    assert.match(h, new RegExp(`hreflang="en" href="${SITE}/"`));
    assert.match(h, new RegExp(`hreflang="fr" href="${SITE}/fr/"`));
    assert.match(h, new RegExp(`hreflang="x-default" href="${SITE}/"`));
    assert.match(h, new RegExp(`<meta property="og:image" content="${SITE}/assets/blog/og-${lang}.png">`));
    assert.match(h, new RegExp(`<meta property="og:locale" content="${locale}">`));
  }
});

test("the homepage has the site header, footer and theme toggle, in its language", async () => {
  const { en, fr } = await pages();
  for (const [html, lang, other, otherUrl] of [[en, "en", "fr", "/fr/"], [fr, "fr", "en", "/"]]) {
    const n = nav(html);
    const homeUrl = lang === "en" ? "/" : "/fr/";
    assert.match(n, new RegExp(`<a class="brand" href="${homeUrl}"`));
    assert.match(n, new RegExp(`href="${homeUrl}#how"`));
    assert.match(n, new RegExp(`href="${homeUrl}#security"`));
    assert.match(n, new RegExp(`href="/${lang}/docs/"`));
    assert.match(n, new RegExp(`href="/${lang}/blog/"`));
    // EN / FR are links to the other homepage, not buttons.
    assert.match(n, new RegExp(`<a href="${otherUrl}" hreflang="${other}"><span lang="${other}">${other.toUpperCase()}</span>`));
    assert.match(n, /<button type="button" class="theme-toggle" aria-pressed="false" hidden(="")?>/);
    assert.equal((html.match(/<footer/g) || []).length, 1);
    assert.match(html, /<footer class="site-footer">/);
    // Every section the nav links exists on the page.
    for (const id of ["how", "security"]) assert.match(main(html), new RegExp(`<section[^>]* id="${id}"`));
  }
});

test("both languages have the same strings, none empty, no em dash and no emoji", () => {
  assert.deepEqual(Object.keys(home.fr).sort(), Object.keys(home.en).sort());
  for (const lang of ["en", "fr"])
    for (const [key, value] of Object.entries(home[lang])) {
      assert.ok(value.trim(), `${lang}.${key} is empty`);
      assert.ok(!value.includes("—"), `${lang}.${key} has an em dash`);
      assert.doesNotMatch(value, /[\p{Emoji_Presentation}★◎⌘]/u, `${lang}.${key} has an emoji or a decorative glyph`);
    }
});

test("the homepage is readable without JS and its motion is opt-in and finite", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  // Reveals hide content only under html.js, inside the no-preference query.
  const motion = /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(motion, /\.js \.reveal \{[^}]*opacity: 0/);
  assert.doesNotMatch(css.replace(motion, ""), /\.reveal[^{]*\{[^}]*opacity: 0/);
  assert.match(tpl, /<script>if \("IntersectionObserver" in window\) document\.documentElement\.classList\.add\("js"\);<\/script>/);
  // Nothing loops forever; the mesh trip starts from site.js only.
  assert.doesNotMatch(css + tpl, /infinite|repeatCount="indefinite"/);
  assert.match(tpl, /<animateMotion [^>]*begin="indefinite" repeatCount="2" fill="freeze"/);
  // The packet's resting frame is drawn without motion.
  assert.match(tpl, /<use class="packet-rest" href="#packet"/);
});

test("the comparison is a table with a caption and scoped headers", async () => {
  const { en, fr } = await pages();
  for (const [html, lang] of [[en, "en"], [fr, "fr"]]) {
    const table = /<table>[\s\S]*?<\/table>/.exec(html)[0];
    assert.ok(table.includes(`<caption class="visually-hidden">${home[lang].cmp_caption}</caption>`));
    assert.equal((table.match(/<th scope="col"/g) || []).length, 2);
    assert.equal((table.match(/<th scope="row"/g) || []).length, 6);
    assert.doesNotMatch(html, /role="(table|row|cell|columnheader)"/);
  }
});

test("headings never skip a level", async () => {
  const { en } = await pages();
  const levels = [...main(en).matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i++)
    assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i - 1]} then h${levels[i]}`);
});

test("homepage colours come from the shared design system tokens", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const tokensCss = await readFile("src/assets/blog/tokens.css", "utf8");
  const defined = (src, t) => new RegExp(`--${t}:`).test(src);
  // Semantic tokens: defined once, in tokens.css; site.css never copies them
  // as hex (it may only re-point them at palette tokens for the Paper phone).
  for (const t of ["surface", "surface-alt", "surface-card", "fg", "fg-muted", "fg-soft", "border",
    "border-strong", "accent", "accent-hover", "field", "status-ok", "danger",
    "warn-bg", "warn-border", "warn-fg", "ble", "wifi", "lora", "net"]) {
    assert.ok(defined(tokensCss, t), `tokens.css defines --${t}`);
    assert.doesNotMatch(css, new RegExp(`--${t}: #`), `site.css does not copy --${t} as hex`);
  }
  // Homepage-only aliases, for Paper and for Ink, chosen or from the system.
  for (const t of ["wash", "ok-bg", "banner-bg", "banner-fg"]) {
    for (const sel of [
      /:root\[data-theme="light"\] \{/,
      /@media not \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="dark"\]\) \{/,
      /:root\[data-theme="dark"\] \{/,
      /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/,
    ]) {
      const at = css.search(sel);
      assert.ok(at >= 0, `${sel}`);
      assert.match(css.slice(at, css.indexOf("}", at)), new RegExp(`--${t}:`), `${sel} sets --${t}`);
    }
  }

  // The markup carries no colour and no inline style: classes and tokens only.
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  assert.doesNotMatch(tpl, /\sstyle="/);
  const svgs = tpl.match(/<svg[\s\S]*?<\/svg>/g) || [];
  assert.ok(svgs.length > 5);
  for (const svg of svgs)
    assert.deepEqual(svg.match(/(?:fill|stroke|stop-color)="#[0-9A-Fa-f]{3,8}"/g) || [], []);
  // Borders over shadows: no drop shadow, no glow.
  assert.doesNotMatch(css, /box-shadow:[^;]*\d+px \d+px [1-9]/);
  assert.doesNotMatch(tpl, /radialGradient/);
});
