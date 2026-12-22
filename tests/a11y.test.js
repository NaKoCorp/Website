import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Accessibility rules a page keeps, checked in the stylesheets and templates
// that carry them.

// The declarations of every rule whose selector list holds `selector`
// (top level or inside a block), joined.
function rulesFor(css, selector) {
  const found = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let m; (m = rule.exec(text)); ) {
    const selectors = m[1].split(",").map((s) => s.trim());
    if (selectors.includes(selector)) found.push(m[2]);
  }
  return found.join(";");
}

test("a link inside a sentence outside the prose is underlined, not told by its colour alone", async () => {
  const blog = await readFile("src/assets/blog/blog.css", "utf8");
  const network = await readFile("src/assets/blog/network.css", "utf8");
  // The release note's changes (inline Markdown, links included) and the
  // network page's notes ("the raw data: nodes.json").
  for (const [css, selector] of [[blog, ".release-note li a"], [network, ".net-note a"]]) {
    assert.match(rulesFor(css, selector), /text-decoration(-line)?: underline/, selector);
  }
});

// The block of the first `@container`/`@media` rule that opens with `prelude`.
function block(css, prelude) {
  const at = css.indexOf(prelude);
  assert.ok(at >= 0, prelude);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return css.slice(at);
}

test("the narrow ledger keeps its column headers for assistive technology: hidden from sight, not from the tree", async () => {
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  const narrow = block(css, "@container (width < 560px) {");
  const thead = rulesFor(narrow, ".prose .ledger thead");
  assert.doesNotMatch(thead, /display:\s*none/, "display: none takes the headers out of the accessibility tree");
  // The same clip as .visually-hidden: off screen, 1px, still read.
  for (const decl of [/position:\s*absolute/, /clip-path:\s*inset\(50%\)|clip:\s*rect\(0,? 0,? 0,? 0\)/, /overflow:\s*hidden/]) assert.match(thead, decl);
});
