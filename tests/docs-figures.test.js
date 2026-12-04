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
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "repeated id");
    // docs-render names the figure after `${name}-title`.
    assert.ok(ids.includes(`${name}-title`));
    for (const [, refs] of html.matchAll(/aria-labelledby="([^"]+)"/g)) {
      for (const ref of refs.split(" ")) assert.ok(ids.includes(ref), `aria-labelledby ${ref}`);
    }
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
    const times = [...html.matchAll(/--t:\s*([\d.]+)s/g)].map((m) => Number(m[1]));
    assert.ok(times.every((x) => x <= 1.2), `a token runs ${Math.max(...times)}s`);
    // A step is visible by default (its final state): nothing hides it.
    for (const [tag] of html.matchAll(/<[^>]*class="[^"]*\ba-in\b[^>]*>/g)) {
      assert.doesNotMatch(tag, /opacity|display|visibility/, tag);
    }
    // A token is hidden by default: it only exists while it moves.
    for (const [tag] of html.matchAll(/<[^>]*class="[^"]*\ba-tok\b[^>]*>/g)) assert.match(tag, /opacity="0"/);
  });
}

// Wide figures that a phone would scroll come with a portrait drawing too,
// shown instead under 560px.
for (const name of ["sync-cycle", "link-device", "by-hand"]) {
  test(`${name}: a wide and a portrait drawing, each with its own title`, () => {
    for (const lang of ["en", "fr"]) {
      const html = render(name, lang);
      assert.equal((html.match(/<svg /g) || []).length, 2);
      assert.match(html, /<svg class="[^"]*\bdiagram-wide\b[^"]*" viewBox="0 0 720 /);
      assert.match(html, /<svg class="[^"]*\bdiagram-narrow\b[^"]*" viewBox="0 0 360 /);
      const titles = [...html.matchAll(/<title id="[^"]+">([^<]+)<\/title>/g)].map((m) => m[1]);
      assert.equal(titles.length, 2);
    }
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
  for (const kf of ["docs-in", "docs-tok", "docs-tok-via"]) {
    const body = new RegExp(`@keyframes ${kf} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1];
    assert.ok(body, `@keyframes ${kf}`);
    // Only transform and opacity move.
    for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity"].includes(prop), `${kf}: ${prop}`);
  }
  // No animation of the figures outside .is-revealed, and none that loops.
  for (const [rule] of css.matchAll(/[^{}]*\.a-(?:in|tok)[^{}]*\{[^}]*animation(?:-name)?:[^}]*\}/g)) {
    if (/animation: none/.test(rule)) continue;
    assert.match(rule, /\.is-revealed/, rule);
    assert.doesNotMatch(rule, /infinite/, rule);
  }
  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(reduced, /\.docs-anim[^{]*\{[^}]*animation: none/);
  // Steps held for the reveal (with scripts) only outside reduced motion.
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.docs-wait \.docs-figure:not\(\.is-revealed\) \.docs-anim \.a-in \{ opacity: 0; \}/);
});
