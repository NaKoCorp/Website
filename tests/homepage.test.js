import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import home from "../src/_data/home.js";
import { iconSvg, pictoSvg, sceneFragment } from "../lib/design.js";
import { SERVED_ICONS } from "../eleventy.config.js";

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

// Red means a threat or a destructive action: an ordinary answer in the
// comparison is not one. Each answer is its word in a text colour, after a
// pixel icon whose form says it: check for yes, cross for no, warning for
// partly or "it depends".
test("the comparison's answers are words in the text colours, each after the icon that says yes, no or partly", async () => {
  const { en, fr } = await pages();
  const css = await readFile("src/assets/css/site.css", "utf8");
  const rules = [...css.matchAll(/([^{}]*\.(?:yes|no|part)\b[^{}]*)\{([^}]*)\}/g)];
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /var\(--(danger|status-ok|yes|warn-fg)\)/, `${selector.trim()}: a status colour for an answer`);
  }
  assert.match(css, /\.compare \.yes \{[^}]*color: var\(--fg\);/);
  assert.match(css, /\.compare :is\(\.no, \.part\) \{[^}]*color: var\(--fg-muted\);/);
  // The built page closes each rect of an icon with its own end tag.
  const iconOf = (cell) => /<svg class="icon"[^>]*width="12"[^>]*>[\s\S]*?<\/svg>/.exec(cell)?.[0].replace(/<rect([^>]*)><\/rect>/g, "<rect$1/>");
  const marks = { yes: iconSvg("check", 12), no: iconSvg("cross", 12), part: iconSvg("warning", 12) };
  for (const [html, lang] of [[en, "en"], [fr, "fr"]]) {
    const t = home[lang];
    const table = /<table>[\s\S]*?<\/table>/.exec(html)[0];
    const answers = [...table.matchAll(/<(td|span) class="(?:col-barking )?(yes|no|part)">([\s\S]*?)<\/\1>/g)].map((m) => ({ kind: m[2], cell: m[3] }));
    const words = (kind) => answers.filter((a) => a.kind === kind).map((a) => a.cell.replace(/<svg[\s\S]*?<\/svg>/, ""));
    assert.deepEqual(words("yes"), [t.cmp_yes, t.cmp_yes, t.cmp_yes, "AGPL-3.0", t.cmp_yes], `${lang}: yes`);
    assert.deepEqual(words("no"), [t.cmp_no, t.cmp_rarely, t.cmp_no, t.cmp_rarely], `${lang}: no`);
    assert.deepEqual(words("part"), [t.cmp_varies, t.cmp_partly, t.cmp_varies], `${lang}: partly`);
    for (const { kind, cell } of answers) assert.equal(iconOf(cell), marks[kind], `${lang}: ${kind}: ${cell.slice(0, 80)}`);
  }
});

// Every rule of a stylesheet, with the at-rules that hold it (comments out).
function cssRules(css) {
  const found = [];
  const walk = (text, within) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim().split(";").pop().trim();
      let depth = 1, j = open + 1;
      for (; j < text.length && depth; j++) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith("@")) walk(body, [...within, prelude]);
      else found.push({ selector: prelude, body, within });
      i = j;
    }
  };
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ""), []);
  return found;
}

// On a phone the answer columns are narrow: a 12px mark and its gap before
// the word left too little room for "Rarement" or "AGPL-3.0", which then
// broke inside. Measured at 280px with the default text: an answer column
// is 74px wide with the first column at 40%, 81px at 34%; the widest answer,
// "AGPL-3.0", is 60px, so its 8px padding on each side leaves it room only
// with the mark above it and the first column narrower. Beside its mark, an
// answer fits from 356px: wider phones keep the mark there.
test("on a phone an answer's mark sits above its word, which is never split at the default text size", async () => {
  const rules = cssRules(await readFile("src/assets/css/site.css", "utf8"));
  const within = (selector, media) => rules.filter((r) => r.selector === selector && r.within.join(" ") === media).map((r) => r.body).join(";");
  // Under 23em (368px at the default text size) the mark takes a line of its
  // own; from 23em up (375px and wider phones) it stays beside its word,
  // where every answer fits from 356px in both languages.
  assert.match(within(".compare :is(.yes, .no, .part) > .icon", "@media (width < 23em)"), /display:\s*block/, "the mark stays beside its word on a narrow phone");
  for (const r of rules.filter((r) => /\.compare[^,]*\.(yes|no|part)\b[^,]*> \.icon/.test(r.selector) && /display:\s*block/.test(r.body))) {
    assert.deepEqual(r.within, ["@media (width < 23em)"], `${r.selector}: the mark leaves its word outside the narrow-phone query`);
  }
  // From 17.5em to 20em (280px to 320px) the first column gives the answers
  // some of its width.
  assert.match(within(".compare thead td", "@media (17.5em <= width < 20em)"), /width:\s*34%/, "the first column keeps 40% under 320px");
  // An answer is never hyphenated, and a yes (one word, or a licence's name)
  // never wraps, except where the text is so large for the screen (under
  // 17.5em) that a word cannot fit its column whole.
  assert.match(within(".compare :is(.yes, .no, .part)", "@media (width >= 17.5em)"), /hyphens:\s*manual/, "an answer can be hyphenated at the default text size");
  assert.match(within(".compare .yes", "@media (width >= 17.5em)"), /white-space:\s*nowrap/, "a yes can wrap at the default text size");
  for (const r of rules.filter((r) => /\.compare[^,]*\.(yes|no|part)\b/.test(r.selector) && /hyphens:\s*manual|white-space:\s*nowrap/.test(r.body))) {
    assert.deepEqual(r.within, ["@media (width >= 17.5em)"], `${r.selector}: kept whole even with text too large for the screen`);
  }
});

test("headings never skip a level", async () => {
  const { en } = await pages();
  const levels = [...main(en).matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i++)
    assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i - 1]} then h${levels[i]}`);
});

test("motion is opt-in and finite: no infinite; animations only inside the no-preference query", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  // Reveals hide content only under html.js, inside the no-preference query.
  const motion = /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/.exec(css)[1];
  assert.match(motion, /\.js \.reveal \{[^}]*opacity: 0/);
  const outside = css.replace(motion, "");
  assert.doesNotMatch(outside, /\.reveal[^{]*\{[^}]*opacity: 0/);
  assert.doesNotMatch(outside, /\banimation(-name)?:/);
  assert.match(tpl, /<script>if \("IntersectionObserver" in window\) document\.documentElement\.classList\.add\("js"\);<\/script>/);
  // Nothing loops forever.
  assert.doesNotMatch(css + tpl, /infinite|repeatCount="indefinite"/);
});

// The <section> elements of a page's main: their class and id, in order.
const sections = (html) => [...main(html).matchAll(/<section class="([^"]*)"(?: id="([^"]*)")?/g)].map((m) => ({ cls: m[1], id: m[2] ?? null }));
// The live scenes of a page, as the fragment wrote them: data-sky, start, end.
function figures(html) {
  const found = [];
  for (const m of html.matchAll(/<figure class="sky-figure" data-sky="([^"]+)"/g)) {
    const end = html.indexOf("</figure>", m.index) + "</figure>".length;
    found.push({ sky: m[1], start: m.index, end, html: html.slice(m.index, end) });
  }
  return found;
}
// The section with this id (or the hero), whole.
function section(html, id) {
  const m = main(html);
  const at = id ? m.indexOf(`id="${id}"`) : m.indexOf('<section class="hero');
  const from = m.lastIndexOf("<section", at);
  return m.slice(from, m.indexOf("</section>", from) + "</section>".length);
}

test("the home page holds exactly three live scenes: the route hero, transports, sealed, each once", async () => {
  const { en, fr } = await pages();
  for (const [html, lang] of [[en, "en"], [fr, "fr"]]) {
    assert.deepEqual(figures(html).map((f) => f.sky), [`route-hero-${lang}`, `transports-${lang}`, `sealed-${lang}`]);
    assert.match(section(html, "how"), new RegExp(`data-sky="transports-${lang}"`));
    assert.match(section(html, "security"), new RegExp(`data-sky="sealed-${lang}"`));
    // The page that holds them loads the sky's stylesheet and module.
    assert.match(head(html), /<link rel="stylesheet" href="\/assets\/design\/sky\.css">/);
    assert.match(html, /<script type="module" src="\/assets\/design\/sky\.js"><\/script>/);
  }
});

test("the hero fragment plays on load (data-autoplay) and is the first scene of the page; no text or control sits inside a .sky", async () => {
  const { en, fr } = await pages();
  for (const [html, lang] of [[en, "en"], [fr, "fr"]]) {
    const [hero, ...rest] = figures(html);
    assert.match(hero.html, /^<figure class="sky-figure" data-sky="route-hero-[a-z]+" data-autoplay(="")? /);
    assert.ok(section(html, null).includes(hero.html), "the hero figure is in the hero section");
    for (const f of rest) assert.doesNotMatch(f.html.slice(0, f.html.indexOf(">")), /data-autoplay/, f.sky);
    // Each figure holds what the foundation wrote, as the build serialises
    // it: the same elements and the same words. The page puts nothing inside
    // a scene, and no scene sits inside a link.
    const fragments = [sceneFragment("route", lang, { hero: true }), sceneFragment("transports", lang), sceneFragment("sealed", lang)];
    const shape = (h) => ({
      tags: (h.match(/<[a-z][\w-]*/g) || []).length,
      text: h.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(),
    });
    fragments.forEach((fragment, i) => assert.deepEqual(shape(figures(html)[i].html), shape(fragment), `scene ${i}`));
    for (const f of figures(html)) assert.doesNotMatch(f.html, /<(a|button|input|select|textarea)\b/, f.sky);
    for (const f of figures(html)) {
      const before = html.slice(0, f.start);
      assert.ok(before.lastIndexOf("<a ") <= before.lastIndexOf("</a>"), `${f.sky} sits inside a link`);
    }
  }
});

test("Blanche appears in one figure only, the hero (its three regions each draw her: count figures, not drawings)", async () => {
  const { en, fr } = await pages();
  for (const html of [en, fr]) {
    const withHer = figures(html).filter((f) => f.html.includes('<g class="sky-mascot"'));
    assert.deepEqual(withHer.map((f) => f.sky.replace(/-(en|fr)$/, "")), ["route-hero"]);
    // No placed sprite anywhere else on the page.
    let rest = main(html);
    for (const f of figures(html)) rest = rest.replace(f.html, "");
    assert.doesNotMatch(rest, /mascot/);
  }
});

test("no radar, no #mesh, no animateMotion, no packet-rest; site.js starts no SMIL", async () => {
  const { en, fr } = await pages();
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  const css = await readFile("src/assets/css/site.css", "utf8");
  const js = await readFile("src/assets/js/site.js", "utf8");
  for (const src of [en, fr, tpl, css])
    assert.doesNotMatch(src, /class="radar"|\.radar\b|id="mesh"|#mesh|animateMotion|packet-rest|packet-move|hero-art|\bchip-[123]\b/);
  assert.doesNotMatch(js, /beginElement|animateMotion|mesh/);
  // Nor any string of the drawings that went.
  for (const lang of ["en", "fr"])
    for (const key of ["mesh_title", "scroll_hint", "m_fetch", "m_legend_store"]) assert.ok(!(key in home[lang]), `${lang}.${key}`);
});

test("the eleven sections keep their ids and order; both languages have the same strings", async () => {
  const { en, fr } = await pages();
  const ids = [null, "why", "how", "journey", "transparency", "post-quantum", "security", "identity", "node", "roadmap", "contribute"];
  for (const html of [en, fr]) {
    const found = sections(html);
    assert.deepEqual(found.map((s) => s.id), ids);
    assert.match(found[0].cls, /\bhero\b/);
  }
  assert.deepEqual(Object.keys(home.fr).sort(), Object.keys(home.en).sort());
  // A section that holds a scene sits on the ground of the sky (surface),
  // and no two neighbouring sections share a ground.
  const grounds = sections(en).map((s) => s.cls.split(/\s+/).find((c) => ["ground", "alt", "tint"].includes(c)));
  assert.deepEqual(grounds.filter((_, i) => [0, 2, 6].includes(i)), ["ground", "ground", "ground"]);
  for (let i = 1; i < grounds.length; i++) assert.notEqual(grounds[i], grounds[i - 1], `sections ${i - 1} and ${i}`);
});

// A pictogram as the build writes it: an empty element with its end tag.
const closed = (html) => html.replace(/<([a-z]+)([^<>]*?)\s*\/>/g, "<$1$2></$1>");
const picto = (name) => closed(pictoSvg(name));

test("the five pillars and the six journey steps each draw their pictogram beside their heading", async () => {
  const pages_ = await pages();
  const [en, fr] = [closed(pages_.en), closed(pages_.fr)];
  const beside = (html, cls, names) => {
    const cards = [...html.matchAll(new RegExp(`<div class="${cls}[ "][\\s\\S]*?<h3`, "g"))].map((m) => m[0]);
    assert.equal(cards.length, names.length, cls);
    names.forEach((name, i) => {
      const card = cards[i];
      assert.ok(card.includes(picto(name)), `${cls} ${i + 1} draws ${name}`);
      // Nothing but the step number between the pictogram and the heading.
      const after = card.slice(card.indexOf(picto(name)) + picto(name).length);
      assert.doesNotMatch(after.replace(/<span class="step-num">\d+<\/span>/, ""), /<(?!\/?div|h3)[a-z]/, `${cls} ${i + 1}`);
    });
  };
  for (const html of [en, fr]) {
    beside(section(html, "why"), "pillar", ["padlock", "signal", "network", "eye", "check"]);
    beside(section(html, "journey"), "step", ["padlock", "clock", "network", "mailbox", "device", "check"]);
    // Post-quantum: two keys joined into a padlock; identity: a key; node: a machine.
    const pq = section(html, "post-quantum");
    const parts = [...pq.matchAll(/<div class="pq-part[^"]*">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
    assert.deepEqual(parts.map((p) => ["key", "padlock"].find((n) => p.includes(picto(n)))), ["key", "key", "padlock"]);
    assert.ok(section(html, "identity").includes(picto("key")));
    assert.ok(section(html, "node").includes(picto("machine")));
    // Every pictogram of the page is 48 px and hidden from assistive technology.
    for (const [svg] of main(html).matchAll(/<svg class="picto"[^>]*>/g)) {
      assert.match(svg, / width="48" height="48"/);
      assert.match(svg, /aria-hidden="true"/);
    }
  }
});

test("the phone mock-up is in the journey section, inside .device-frame", async () => {
  const { en, fr } = await pages();
  for (const html of [en, fr]) {
    assert.doesNotMatch(section(html, null), /phone-screen|class="phone/);
    const journey = section(html, "journey");
    const frame = journey.indexOf('class="device-frame');
    assert.ok(frame > 0, "a device frame in the journey");
    assert.ok(journey.indexOf('class="phone-screen', frame) > frame, "the phone screen inside it");
    // Every phone mock-up of the page sits in a device frame, with no hardware drawn around it.
    const screens = main(html).match(/class="phone-screen/g).length;
    assert.equal(main(html).match(/class="device-frame/g).length, screens);
    assert.doesNotMatch(main(html), /phone-notch|class="phone( |")/);
  }
  const chrome = await readFile("src/assets/blog/chrome.css", "utf8");
  // The rule app screenshots share (figure.shot > picture, layouts.test.js).
  const rule = /\.device-frame,\s*figure\.shot > picture \{([^}]*)\}/.exec(chrome)[1];
  assert.match(rule, /border: 1px solid var\(--border-strong\)/);
  assert.match(rule, /border-radius: var\(--radius-panel\)/);
  assert.match(rule, /max-inline-size: min\(100%, 390px\)/);
  assert.doesNotMatch(rule, /shadow/);
});

test("roadmap markers are dots beside words, lit for done and off for planned, and the state is also in the text; .checks and .threat-q draw check and cross by mask", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const rule = (sel) => {
    const m = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css);
    assert.ok(m, sel);
    return m[1];
  };
  // A dot of the grid: round, on the pitch, at the small size for off and the lit size for lit.
  const marker = rule(".phase li::before");
  assert.match(marker, /border-radius: 50%/);
  assert.match(marker, /background: var\(--dot-off\)/);
  assert.match(marker, /var\(--dot-size-small\) \* var\(--pitch\)/);
  const lit = rule(".phase.done li::before");
  assert.match(lit, /background: var\(--dot-route\)/);
  assert.match(lit, /var\(--dot-size-lit\) \* var\(--pitch\)/);
  assert.doesNotMatch(css, /content: "[○●✓✗]/);
  // The state is a word: each phase's tag says it, with no glyph.
  for (const lang of ["en", "fr"])
    for (const key of ["ph1_tag", "ph2_tag", "ph3_tag", "ph4_tag", "cta_btn"]) {
      assert.doesNotMatch(home[lang][key], /[○●✓✗↗→]/, `${lang}.${key}`);
      assert.match(home[lang][key], /\p{L}/u, `${lang}.${key}`);
    }
  // The checks and the threats: pixel icons drawn by mask, in the colour of their words.
  for (const [sel, icon] of [[".checks li::before", "check"], [".threat-q::before", "cross"], [".threat-a::before", "check"]]) {
    const r = rule(sel);
    assert.match(r, new RegExp(`mask: url\\("/assets/design/icons/${icon}-icon\\.svg"\\)`), sel);
    assert.match(r, /background-color: currentColor/, sel);
    assert.match(r, /(inline-size|width): (12|24)px/, sel);
  }
  for (const icon of ["check", "cross"]) assert.ok(SERVED_ICONS.includes(icon), icon);
  assert.doesNotMatch(css, /data:image/);
});

test("home page colours come from tokens: no hex in home.njk or site.css", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  assert.deepEqual(css.match(/#[0-9A-Fa-f]{3,8}\b/g) || [], []);
  assert.deepEqual(tpl.match(/(?:fill|stroke|stop-color|color)[=:]\s*"?#[0-9A-Fa-f]{3,8}/g) || [], []);
  // The markup carries no inline style: classes and tokens only.
  assert.doesNotMatch(tpl, /\sstyle="/);
  // Borders over shadows: no drop shadow, no glow, no gradient.
  assert.doesNotMatch(css, /box-shadow/);
  assert.doesNotMatch(css + tpl, /radialGradient|radial-gradient|linear-gradient/);
});

// The hero fragment switches its three regions by the figure's width, inside
// each region's SVG. site.css repeats that switch so it holds from the first
// paint. The two must agree, or between an old and a new width every region
// is hidden and the hero goes blank.
test("site.css holds the hero fragment's own region switch, width for width", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const rule = /@container \(width ([<>]=?) (\d+px)\) \{\s*[^{]*?> \.sky(\[data-layout="(\w+)"\]|:not\(\[data-layout="(\w+)"\]\)) \{ display: none; \}/g;
  const key = (m) => `${m[1]} ${m[2]} ${m[4] ? m[4] : `not ${m[5]}`}`;
  const inSite = new Set([...css.matchAll(rule)].filter((m) => m[0].includes(".hero .sky-figure")).map(key));
  for (const lang of ["en", "fr"]) {
    const fragment = sceneFragment("route", lang, { hero: true });
    const switches = [...fragment.matchAll(rule)].map(key);
    assert.equal(switches.length, 4, `${lang}: the fragment switches its three regions in four rules`);
    assert.deepEqual([...inSite].sort(), [...new Set(switches)].sort(),
      `the hero's region switch in design/art/scenes/route.hero.${lang}.html changed: update the four .hero .sky-figure rules in src/assets/css/site.css to match`);
  }
});

test("the hero's three points, the transport cards' zones and the contribute cards draw what they say", async () => {
  const { en, fr } = await pages();
  const icon = (name, size) => closed(iconSvg(name, size));
  for (const [raw, lang] of [[en, "en"], [fr, "fr"]]) {
    const html = closed(raw);
    const points = /<ul class="hero-points"[\s\S]*?<\/ul>/.exec(section(html, null))[0];
    const items = [...points.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    assert.deepEqual(items.map((li) => ["padlock", "lora", "check"].find((n) => li.startsWith(icon(n, 24)))), ["padlock", "lora", "check"]);
    const t = home[lang];
    const zones = [...section(html, "how").matchAll(/<div class="zone">([\s\S]*?)<\/div>/g)].map((m) => m[1]);
    assert.deepEqual(zones, [t.mz_a, t.mz_a, t.mz_b, t.mz_c]);
    const cards = [...section(html, "contribute").matchAll(/<a class="cta-card[^"]*"[^>]*>\s*(<svg[\s\S]*?<\/svg>)/g)].map((m) => m[1]);
    assert.deepEqual(cards.map((svg) => ["eye", "machine", "code", "heart"].find((n) => svg === icon(n, 24))), ["eye", "machine", "code", "heart"]);
  }
  // An icon inside a link is the icon of a control, so the guard against the
  // sky's own shapes applies to it.
  const tpl = await readFile("src/_includes/home.njk", "utf8");
  for (const [, link] of tpl.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g))
    for (const [call] of link.matchAll(/\{% icon [^%]*%\}/g)) assert.match(call, /"control" %\}$/, call);
});

test("the phones keep the app's own characters", async () => {
  const { en, fr } = await pages();
  for (const html of [en, fr]) {
    const dots = [...section(html, "transparency").matchAll(/<span class="tl-dot [^"]*" aria-hidden="true">([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(dots, ["✎", "ᛒ", "≋", "◎", "✓"]);
  }
});

// Below 67.5em the two-column blocks stack. A selector that sets its own
// columns must be stacked there too, or it outranks the stacking rule.
test("every two-column block of the home page stacks below 67.5em", async () => {
  const css = await readFile("src/assets/css/site.css", "utf8");
  const start = css.indexOf("@media (width < 67.5em) {");
  assert.ok(start > 0);
  const narrow = css.slice(start, css.indexOf("\n}\n", start));
  const stacked = new Set([...narrow.matchAll(/^\s*([^{}@]+?)\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/gm)]
    .flatMap((m) => m[1].split(",").map((s) => s.trim())));
  const outside = css.slice(0, start);
  for (const [, sel] of outside.matchAll(/^([^{}@\n]+?)\s*\{[^}]*grid-template-columns: minmax\(0, [\d.]+fr\) minmax\(0, [\d.]+fr\)[;}\s]/gm))
    for (const s of sel.split(",").map((x) => x.trim()))
      if (/^\.(split|hero-text|layers|receipt|journey-body)\b/.test(s)) assert.ok(stacked.has(s), `${s} stacks below 67.5em`);
});
