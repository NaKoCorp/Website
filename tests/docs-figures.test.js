import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import nunjucks from "nunjucks";

// The documentation figures (src/_includes/docs/figures), rendered as the
// docsBody filter renders them: one template, `{ lang }`.
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader("src/_includes"), { autoescape: true });
const render = (name, lang) => env.render(`docs/figures/${name}.njk`, { lang });

const ANIMATED = ["docs-route", "sync-cycle", "link-device", "dht-replication", "wake-path", "release-verify"];
const STILL = ["concepts-map", "by-hand", "relay-in-the-network", "deploy-topologies", "trust-boundaries", "crates-map"];
const css = readFileSync("src/assets/docs/docs.css", "utf8");

const inner = (html, tag) => new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(html)?.[1].trim() ?? "";

for (const name of [...ANIMATED, ...STILL]) {
  test(`${name}: an inline SVG with a title and a description in each language`, () => {
    const en = render(name, "en");
    const fr = render(name, "fr");
    for (const html of [en, fr]) {
      assert.match(html, /<svg[^>]* class="diagram[ "]/);
      assert.match(html, /role="img"/);
      assert.ok(inner(html, "title"), "empty <title>");
      assert.ok(inner(html, "desc"), "empty <desc>");
      // Inlined into Markdown: a blank line would end the HTML block.
      assert.doesNotMatch(html, /\n[ \t]*\n/, "blank line in the figure");
    }
    assert.notEqual(inner(en, "title"), inner(fr, "title"));
    assert.notEqual(inner(en, "desc"), inner(fr, "desc"));
  });

  test(`${name}: every id is prefixed with the figure name and every reference resolves`, () => {
    const html = render(name, "en");
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length >= 2);
    // relay-in-the-network includes the blog diagram of the same name.
    for (const id of ids) assert.ok(id.startsWith(`${name}-`), `id ${id}`);
    const labelled = /aria-labelledby="([^"]+)"/.exec(html)[1].split(" ");
    for (const ref of labelled) assert.ok(ids.includes(ref), `aria-labelledby ${ref}`);
    for (const [, ref] of html.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref), `url(#${ref})`);
  });
}

for (const name of ANIMATED) {
  test(`${name}: animated, once, within six seconds`, () => {
    const html = render(name, "en");
    assert.match(html, /<svg[^>]* class="[^"]*\bdocs-anim\b/);
    assert.match(html, /class="[^"]*\ba-(in|tok)\b/, "no animated part");
    // Each part starts at --d and lasts at most 1.2s.
    const delays = [...html.matchAll(/--d:\s*([\d.]+)s/g)].map((m) => Number(m[1]));
    assert.ok(delays.length > 0);
    assert.ok(Math.max(...delays) + 1.2 <= 6, `last part starts at ${Math.max(...delays)}s`);
    // A token is hidden by default: it only exists while it moves.
    for (const [tag] of html.matchAll(/<[^>]*class="[^"]*\ba-tok\b[^>]*>/g)) assert.match(tag, /opacity="0"/);
  });
}

for (const name of STILL) {
  test(`${name}: still`, () => {
    assert.doesNotMatch(render(name, "en"), /docs-anim/);
  });
}

test("the figure animations play under .is-revealed and stop under reduced motion", () => {
  for (const part of ["a-in", "a-tok"]) {
    const rule = new RegExp(`\\.is-revealed \\.docs-anim[^{]*\\.${part}[^{]*\\{[^}]*animation:`);
    assert.match(css, rule, `${part} is not keyed off .is-revealed`);
  }
  for (const kf of ["docs-in", "docs-tok"]) assert.match(css, new RegExp(`@keyframes ${kf}\\b`));
  // No animation of the figures outside .is-revealed, and none that loops.
  for (const [rule] of css.matchAll(/[^{}]*\.a-(?:in|tok)[^{}]*\{[^}]*animation(?:-name)?:[^}]*\}/g)) {
    if (/animation: none/.test(rule)) continue;
    assert.match(rule, /\.is-revealed/, rule);
    assert.doesNotMatch(rule, /infinite/, rule);
  }
  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(reduced, /\.docs-anim[^{]*\{[^}]*animation: none/);
});
