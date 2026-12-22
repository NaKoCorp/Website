import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";
import { labels } from "../lib/i18n.js";
import { SERVED_ICONS, servedSource } from "../eleventy.config.js";

// Every inline <svg> of the built pages is one of these, by its class. A
// docs figure is drawn as a diagram, so it carries `diagram` too.
const KINDS = new Set([
  "icon", // a pixel icon ({% icon %})
  "picto", // a dot pictogram ({% picto %})
  "sky-svg", // a live scene ({% sky %}, {% cover %})
  "sky-sample", // the sample of a shape in a scene's key
  "diagram", // a diagram of an article, or a figure of the docs
  "map", // the network map
]);
// Known exceptions, each deleted by the task that redraws it.
// Task 4 redraws the home page: until then only its header and footer count.
const HOME_UNTIL_TASK_4 = new Set(["index.html", join("fr", "index.html")]);
// Task 5 replaces the drawn covers of the blog with scenes.
const COVER_ART_UNTIL_TASK_5 = "cover-art";
// The home page's stylesheet, redrawn with it in Task 4.
const SITE_CSS_UNTIL_TASK_4 = join("css", "site.css");

const GLYPHS = /[◐○●✗✓]/;
// Arrows drawn as characters. In running prose an arrow is content ("Alice →
// Bob"); it stands for an icon when it is the whole text of an element, or
// when it opens or closes the text of a control (a link that goes on).
const ARROWS = /[→←↗]/;
const ARROW_EDGE = /^[→←↗]|[→←↗]$/;
const ICON_SIZES = ["12", "24", "36"];
const CONTROLS = new Set(["a", "button", "summary"]);

// ---- A small HTML reader: enough for the built pages (well formed, ours). ----

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style"]);
const TOKEN = /<!--[\s\S]*?-->|<!\w[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|[^<]+|</g;
const ATTR = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function parse(html) {
  const root = { name: "#root", attrs: {}, children: [], parent: null };
  let node = root;
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(html)); ) {
    const [whole, closing, rawName, rawAttrs = "", selfClosing] = m;
    if (!rawName) {
      if (!whole.startsWith("<")) node.children.push({ text: whole, parent: node });
      continue;
    }
    const name = rawName.toLowerCase();
    if (closing) {
      let open = node;
      while (open !== root && open.name !== name) open = open.parent;
      if (open === root) continue;
      open.end = m.index + whole.length;
      node = open.parent;
      continue;
    }
    const attrs = {};
    for (const [, key, a, b, c] of rawAttrs.matchAll(ATTR)) attrs[key.toLowerCase()] = a ?? b ?? c ?? "";
    const element = { name, attrs, children: [], parent: node, start: m.index };
    node.children.push(element);
    if (RAW.has(name)) {
      const close = html.indexOf(`</${name}`, TOKEN.lastIndex);
      element.children.push({ text: html.slice(TOKEN.lastIndex, close), parent: element });
      TOKEN.lastIndex = html.indexOf(">", close) + 1;
      element.end = TOKEN.lastIndex;
    } else if (!selfClosing && !VOID.has(name)) {
      node = element;
    } else {
      element.end = TOKEN.lastIndex;
    }
  }
  return root;
}

function* walk(node) {
  for (const child of node.children ?? []) {
    yield child;
    yield* walk(child);
  }
}
const elements = (node, name) => [...walk(node)].filter((n) => n.name === name);
const classes = (node) => (node.attrs?.class ?? "").split(/\s+/).filter(Boolean);
const ancestor = (node, test) => {
  for (let p = node.parent; p; p = p.parent) if (test(p)) return p;
  return null;
};
// The text a reader gets from a node: what an icon's svg holds is not text.
const textOf = (node) =>
  node.text !== undefined ? node.text : node.name === "svg" ? "" : (node.children ?? []).map(textOf).join("");
const accessibleName = (control) =>
  (control.attrs["aria-label"] ?? "").trim() || (control.attrs["aria-labelledby"] ? "(labelled by)" : "") || textOf(control).replace(/\s+/g, " ").trim();

// ---- The set, by drawing: an inline icon is its file with a size and a class. ----

// The build writes an empty element with its end tag (<rect></rect>), the
// file with a slash (<rect/>): both read the same here.
const bodyOf = (svg) =>
  svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>")).replace(/<([a-z]+)([^<>]*?)\s*\/>/g, "<$1$2></$1>");
let set;
async function iconSet() {
  if (set) return set;
  const dir = "design/art/pictograms";
  const names = (await readdir(dir)).filter((f) => f.endsWith("-icon.svg"));
  set = new Map();
  for (const file of names) set.set(bodyOf((await readFile(join(dir, file), "utf8")).trim()), file.replace(/-icon\.svg$/, ""));
  return set;
}
const iconName = async (html, svg) => (await iconSet()).get(bodyOf(html.slice(svg.start, svg.end))) ?? null;

// ---- One build: the real site, drafts shown (the style guide), the docs fixture. ----

let built;
function site() {
  built ??= (async () => {
    const previous = process.env.BARKING_DOCS_DIR;
    process.env.BARKING_DOCS_DIR = "tests/fixtures/docs";
    try {
      const pages = new Map();
      await withSite(
        {},
        async (out) => {
          const files = (await readdir(out, { recursive: true })).filter((f) => f.endsWith(".html"));
          for (const file of files) pages.set(file, await readFile(join(out, file), "utf8"));
        },
        { drafts: true },
      );
      return pages;
    } finally {
      if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
      else process.env.BARKING_DOCS_DIR = previous;
    }
  })();
  return built;
}

// Each page with its tree; the parts of it that count (the home page: its
// header and footer only, until Task 4).
let parsed;
async function trees() {
  parsed ??= (async () => {
    const out = [];
    for (const [file, html] of await site()) {
      const root = parse(html);
      const scopes = HOME_UNTIL_TASK_4.has(file)
        ? [...walk(root)].filter((n) => (n.name === "header" && classes(n).includes("site-nav")) || (n.name === "footer" && classes(n).includes("site-footer")))
        : [root];
      out.push({ file, html, root, scopes });
    }
    return out;
  })();
  return parsed;
}
const inScopes = (scopes, name) => scopes.flatMap((scope) => elements(scope, name));

test("every inline svg of every built page is a pixel icon, a dot pictogram, a scene, a diagram, a figure or the map", async () => {
  const pages = await trees();
  assert.ok(pages.length > 60, `only ${pages.length} pages built`);
  assert.ok(pages.some((p) => p.file.startsWith(join("en", "docs"))), "the docs are built");
  const unknown = [];
  for (const { file, scopes } of pages) {
    for (const svg of inScopes(scopes, "svg")) {
      if (ancestor(svg, (p) => p.name === "svg")) continue; // part of a drawing
      const kind = classes(svg);
      if (kind.includes(COVER_ART_UNTIL_TASK_5)) continue;
      if (!kind.some((c) => KINDS.has(c))) unknown.push(`${file}: <svg class="${kind.join(" ")}" viewBox="${svg.attrs.viewbox ?? ""}">`);
    }
  }
  assert.deepEqual([...new Set(unknown)], []);
});

test("a pixel icon is 12, 24 or 36 px, aria-hidden beside its word; a control that shows only an icon has a name", async () => {
  const problems = [];
  let icons = 0;
  for (const { file, html, scopes } of await trees()) {
    for (const svg of inScopes(scopes, "svg").filter((s) => classes(s).includes("icon"))) {
      icons++;
      const where = `${file}: ${(await iconName(html, svg)) ?? "an icon not of the set"}`;
      if (!(await iconName(html, svg))) problems.push(where);
      const { width, height } = svg.attrs;
      if (width !== height || !ICON_SIZES.includes(width)) problems.push(`${where} is ${width} × ${height}`);
      if (svg.attrs["aria-hidden"] !== "true") problems.push(`${where} is not aria-hidden`);
      // An icon in a <template> waits for a script to put it beside its word.
      if (ancestor(svg, (p) => p.name === "template")) continue;
      const control = ancestor(svg, (p) => CONTROLS.has(p.name));
      if (control) {
        if (!accessibleName(control)) problems.push(`${where}: its <${control.name}> has no name`);
      } else if (!textOf(svg.parent).trim()) {
        problems.push(`${where}: no word beside it`);
      }
    }
  }
  assert.ok(icons > 100, `only ${icons} icons`);
  assert.deepEqual([...new Set(problems)], []);
});

test("no control draws the relay or the phone grid", async () => {
  const found = [];
  for (const { file, html, scopes } of await trees()) {
    for (const svg of inScopes(scopes, "svg")) {
      const name = await iconName(html, svg);
      if ((name === "relay" || name === "phone") && ancestor(svg, (p) => CONTROLS.has(p.name) || p.name === "label"))
        found.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(found, []);
});

test("no page uses ◐ ○ ● ✗ ✓, or an arrow character, as an icon", async () => {
  // Inside pre, code and the text of a drawing they are content.
  const content = new Set(["pre", "code", "svg", "script", "style"]);
  const found = [];
  for (const { file, scopes } of await trees()) {
    for (const scope of scopes) {
      for (const node of walk(scope)) {
        if (node.text === undefined) continue;
        if (ancestor(node, (p) => content.has(p.name))) continue;
        const text = node.text.trim();
        const arrowIcon =
          ARROWS.test(text) && (/^[→←↗\s]+$/.test(text) || (ARROW_EDGE.test(text) && ancestor(node, (p) => CONTROLS.has(p.name))));
        if (!GLYPHS.test(text) && !arrowIcon) continue;
        found.push(`${file}: ${text.slice(0, 60)}`);
      }
    }
  }
  // Nor does a stylesheet, as generated content.
  const dir = "src/assets";
  for (const file of (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(".css"))) {
    if (file === SITE_CSS_UNTIL_TASK_4) continue;
    const css = await readFile(join(dir, file), "utf8");
    for (const [decl] of css.matchAll(/content:[^;}]*/g)) if (GLYPHS.test(decl) || ARROWS.test(decl)) found.push(`${file}: ${decl}`);
  }
  assert.deepEqual([...new Set(found)], []);
});

test("every icon a stylesheet masks is served, and the build serves no other", async () => {
  const dir = "src/assets";
  const masked = new Set();
  for (const file of (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(".css"))) {
    const css = await readFile(join(dir, file), "utf8");
    for (const [url, name] of css.matchAll(/\/assets\/design\/icons\/([a-z0-9-]+)-icon\.svg/g)) {
      assert.ok(servedSource(url), `${file}: ${url} is not served (SERVED_ICONS)`);
      masked.add(name);
    }
  }
  assert.deepEqual([...masked].sort(), [...SERVED_ICONS].sort());
});

test("header: the lockup, the logo and the cockerel are unchanged; the menu button and the theme switch draw menu and theme", async () => {
  // The marks themselves, byte for byte.
  const sha = async (f) => createHash("sha256").update(await readFile(f)).digest("hex");
  assert.equal(await sha("src/assets/nakocorp-logo.svg"), "d211816455334106816edd66366b5cd7177d3868a926eab7b5be379cec03deb7");
  assert.equal(await sha("src/assets/blog/coq-light.svg"), "a67c795a03f6632c20d7b762f72c2e2df15f25fe66f9761c5959ef2ff77e0849");
  assert.equal(await sha("src/assets/blog/coq-dark.svg"), "e33871deb337aa74e0887fd28d830b610c99994e562e972768a07077e202f15f");
  const pages = await site();
  for (const [file, lang] of [["index.html", "en"], [join("fr", "index.html"), "fr"], [join("en", "blog", "index.html"), "en"], [join("fr", "docs", "index.html"), "fr"]]) {
    const html = pages.get(file);
    const l = labels[lang];
    const header = /<header class="site-nav">[\s\S]*?<\/header>/.exec(html)[0];
    const footer = /<footer class="site-footer">[\s\S]*?<\/footer>/.exec(html)[0];
    assert.match(
      header,
      new RegExp(`<a class="brand" href="${l.homeUrl}" aria-label="Barking"[^>]*>\\s*<span class="logo-tile"><img src="/assets/nakocorp-logo.svg" alt="" width="48" height="45"></span>\\s*<span class="brand-name">Barking</span>\\s*<span class="brand-by">by NakoCorp</span>\\s*</a>`),
      file,
    );
    assert.match(footer, /<span class="logo-tile logo-tile-sm"><img src="\/assets\/nakocorp-logo.svg" alt="" width="36" height="34"><\/span>/, file);
    assert.match(
      footer,
      new RegExp(`<span class="french-mark"><img class="coq-light" src="/assets/blog/coq-light.svg" alt="" width="18" height="18"><img class="coq-dark" src="/assets/blog/coq-dark.svg" alt="" width="18" height="18">${l.frenchMark}</span>`),
      file,
    );

    const root = parse(header);
    const button = (cls) => elements(root, "button").find((b) => classes(b).includes(cls));
    const drawn = async (b) => Promise.all(elements(b, "svg").map(async (s) => [await iconName(header, s), s.attrs.width]));
    const menu = button("menu-button");
    assert.deepEqual(await drawn(menu), [["menu", "24"]], file);
    assert.equal(accessibleName(menu), l.navMenu, file);
    const toggle = button("theme-toggle");
    assert.deepEqual(await drawn(toggle), [["theme", "24"]], file);
    assert.equal(accessibleName(toggle), l.themeDark, file);
    assert.ok("hidden" in toggle.attrs, `${file}: the theme switch shows without a script`);
    assert.doesNotMatch(header, /◐/);
    // Each group's trigger draws the chevron beside its word.
    for (const trigger of elements(root, "button").filter((b) => classes(b).includes("nav-group-trigger")))
      assert.deepEqual(await drawn(trigger), [["chevron", "12"]], file);
  }
});

test("previous and next links draw the set's arrow, hidden; previous turns it in CSS", async () => {
  let links = 0;
  for (const { file, html, scopes } of await trees()) {
    for (const scope of scopes) {
      for (const a of elements(scope, "a").filter((n) => n.attrs.rel === "prev" || n.attrs.rel === "next")) {
        const icons = elements(a, "svg").filter((svg) => classes(svg).includes("icon"));
        assert.equal(icons.length, 1, `${file}: ${a.attrs.rel}`);
        assert.equal(await iconName(html, icons[0]), "arrow", `${file}: ${a.attrs.rel}`);
        assert.equal(icons[0].attrs["aria-hidden"], "true");
        links++;
      }
    }
  }
  assert.ok(links > 20, `${links} links`);
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  assert.match(css, /\.post-nav-prev \.icon\s*\{[^}]*scale:\s*-1 1/);
});
