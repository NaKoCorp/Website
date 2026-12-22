// The geometry of the site's diagrams and figures, recorded so that a change
// of colour or class can never move or reshape a drawing by accident
// (tests/figure-geometry.test.js compares each file with the record).
//
//   node scripts/figure-geometry.js                  record the working tree
//   node scripts/figure-geometry.js --from <ref>     record a git commit instead
//
// Run it after a change that means to move or reshape a drawing, and commit
// the record with that change.
//
// What is recorded, per file, as a SHA-256 of these lines in source order:
// - every tag that carries a geometry attribute, with its name and the text of
//   those attributes: d, points, x, y, x1, y1, x2, y2, dx, dy, width, height,
//   cx, cy, r, rx, ry, transform, viewBox, refX, refY, markerWidth,
//   markerHeight, orient, stroke-width, stroke-dasharray, stroke-linecap,
//   stroke-linejoin, marker-start, marker-mid, marker-end, and the style
//   attribute (where a moving part keeps its path, --x, --y, --mx, --my, and
//   its timing);
// - every {% set %} and {% for %} of the template but the text table
//   (`set t = {...}`), since loops and variables place shapes too.
// Colours are not geometry: inside what is recorded, every var(--token) and
// currentColor reads as one placeholder, so a token can change freely. Fill,
// stroke, opacity, class, font and the words are not recorded.
//
// The home page's diagrams live inside src/_includes/home.njk: only its
// <svg> elements named by a <title> id are recorded (#rc-title, #id-title).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const RECORD = "tests/fixtures/figure-geometry.json";
export const DIRS = ["src/_includes/diagrams", "src/_includes/docs/figures"];
export const HOME = { file: "src/_includes/home.njk", titles: ["rc-title", "id-title"] };

const GEOMETRY = new Set(
  (
    "d points x y x1 y1 x2 y2 dx dy width height cx cy r rx ry transform viewBox refX refY markerWidth " +
    "markerHeight orient stroke-width stroke-dasharray stroke-linecap stroke-linejoin marker-start " +
    "marker-mid marker-end style"
  ).split(" "),
);

const colourless = (s) => s.replace(/var\(--[\w-]+\)/g, "var()").replace(/\bcurrentColor\b/g, "var()").replace(/\s+/g, " ").trim();

// The tags of a template, `<` to `>`, skipping a `>` inside quotes or inside
// a Nunjucks {{ }} / {% %}.
function* tags(src) {
  for (let i = src.indexOf("<"); i >= 0; i = src.indexOf("<", i + 1)) {
    if (!/[A-Za-z]/.test(src[i + 1] ?? "")) continue;
    let j = i + 1;
    let quote = null;
    for (; j < src.length; j++) {
      const c = src[j];
      if (src.startsWith("{{", j) || src.startsWith("{%", j)) {
        const end = src.indexOf(src[j + 1] === "{" ? "}}" : "%}", j + 2);
        j = end < 0 ? src.length : end + 1;
      } else if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    yield src.slice(i, j + 1);
    i = j;
  }
}

/** The lines that stand for the geometry of one template's source. */
export function geometryLines(src) {
  const lines = [];
  // The tags first, then the statements, each in source order.
  for (const tag of tags(src)) {
    const name = /^<([\w:-]+)/.exec(tag)[1];
    const attrs = [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].filter(([, a]) => GEOMETRY.has(a));
    if (attrs.length) lines.push(`<${name} ${attrs.map(([, a, v]) => `${a}="${colourless(v)}"`).join(" ")}>`);
  }
  for (const [stmt] of src.matchAll(/\{%-?\s*(?:set|for)\b[\s\S]*?-?%\}/g)) {
    if (/^\{%-?\s*set\s+t\s*=\s*\{/.test(stmt)) continue;
    lines.push(colourless(stmt));
  }
  return lines;
}

/** The home page's diagrams: each <svg>…</svg> whose title has one of `titles` as id. */
export function homeDiagrams(src, titles = HOME.titles) {
  const out = {};
  for (const [svg] of src.matchAll(/<svg\b[\s\S]*?<\/svg>/g)) {
    const id = titles.find((t) => svg.includes(`<title id="${t}"`));
    if (id) out[`${HOME.file}#${id}`] = svg;
  }
  return out;
}

const digest = (lines) => createHash("sha256").update(lines.join("\n")).digest("hex");

/** { path: { sha256, lines } } for every diagram and figure, read through `read(path)` from `files`. */
export function recordOf(files, read) {
  const record = {};
  for (const path of files.filter((f) => f.endsWith(".njk")).sort()) {
    const lines = geometryLines(read(path));
    record[path] = { sha256: digest(lines), lines: lines.length };
  }
  for (const [key, svg] of Object.entries(homeDiagrams(read(HOME.file)))) {
    const lines = geometryLines(svg);
    record[key] = { sha256: digest(lines), lines: lines.length };
  }
  return record;
}

function main() {
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));
  const at = process.argv.indexOf("--from");
  const ref = at >= 0 ? process.argv[at + 1] : null;
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  const files = ref
    ? git("ls-tree", "-r", "--name-only", ref, "--", ...DIRS).split("\n").filter(Boolean)
    : git("ls-files", "--", ...DIRS).split("\n").filter(Boolean);
  const read = ref ? (p) => git("show", `${ref}:${p}`) : (p) => readFileSync(p, "utf8");
  const record = recordOf(files, read);
  writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${RECORD}: ${Object.keys(record).length} drawings${ref ? ` from ${ref}` : ""}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
