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
  for (let m; (m = rule.exec(css)); ) {
    const selectors = m[1].split(",").map((s) => s.replace(/\/\*[\s\S]*?\*\//g, "").trim());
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
