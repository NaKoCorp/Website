import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECORD, drawingFiles, geometryLines, recordOf } from "../scripts/figure-geometry.js";

// Diagrams and figures change colour with the identity, never shape: what
// scripts/figure-geometry.js reads as their geometry (coordinates, sizes,
// paths, transforms, view boxes, strokes' widths and dashes, text anchors and
// sizes, and every Nunjucks statement and output but colours and the text
// table) must equal the committed record, file by file. The test lists the
// files as the script does, so running the script records a new drawing.
const recorded = JSON.parse(readFileSync(RECORD, "utf8"));
const today = recordOf(drawingFiles(), (p) => readFileSync(p, "utf8"));
const AGAIN = `if the change is meant, record it again: node scripts/figure-geometry.js`;

test("diagrams and figures: geometry unchanged (the path data of each file is byte-equal to main's)", () => {
  for (const [path, { sha256 }] of Object.entries(recorded)) {
    assert.ok(today[path], `${path}: in the record, not in the site; ${AGAIN}`);
    assert.equal(today[path].sha256, sha256, `${path}: its geometry changed; ${AGAIN}`);
  }
  for (const path of Object.keys(today)) {
    assert.ok(recorded[path], `${path}: not in the record; ${AGAIN}`);
  }
});

const SAMPLE = `{#- a comment -#}
{%- set t = { en: { a: "x" } }[lang] -%}
{%- macro relay(x, y, down) %}
<rect x="{{ x }}" y="{{ y }}" width="32" height="16" fill="var(--surface-alt)" stroke="{{ 'var(--dot-ahead)' if down else 'var(--dot-node)' }}"{% if down %} stroke-dasharray="3 3"{% endif %}/>
{%- endmacro %}
<svg viewBox="0 0 100 60">
{{ relay(10, 20, false) }}
<text x="50" y="50" text-anchor="middle" font-size="12" fill="currentColor">{{ t.a }}</text>
</svg>`;
const same = (a, b) => assert.deepEqual(geometryLines(a), geometryLines(b));
const differs = (a, b) => assert.notDeepEqual(geometryLines(a), geometryLines(b));

test("the geometry record sees a moved macro call, a changed if and a changed text anchor or size", () => {
  differs(SAMPLE, SAMPLE.replace("relay(10, 20, false)", "relay(30, 20, false)"));
  differs(SAMPLE, SAMPLE.replace("macro relay(x, y, down)", "macro relay(y, x, down)"));
  differs(SAMPLE, SAMPLE.replace("{% if down %}", "{% if not down %}"));
  differs(SAMPLE, SAMPLE.replace('text-anchor="middle"', 'text-anchor="start"'));
  differs(SAMPLE, SAMPLE.replace('font-size="12"', 'font-size="40"'));
});

test("the geometry record ignores colours, the text table and comments", () => {
  same(SAMPLE, SAMPLE.replace("'var(--dot-ahead)' if down else 'var(--dot-node)'", "'var(--fg-soft)'"));
  same(SAMPLE, SAMPLE.replace('fill="currentColor"', 'fill="var(--fg-muted)"'));
  same(SAMPLE, SAMPLE.replace('fill="var(--surface-alt)"', 'fill="var(--wash)"'));
  same(SAMPLE, SAMPLE.replace('a: "x"', 'a: "longer words"'));
  same(SAMPLE, SAMPLE.replace("a comment", "another comment"));
});
