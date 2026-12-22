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
//   stroke-linejoin, marker-start, marker-mid, marker-end, text-anchor,
//   font-size, dominant-baseline, and the style attribute (where a moving
//   part keeps its path, --x, --y, --mx, --my, and its timing);
// - every Nunjucks statement and output of the template, {% ... %} and
//   {{ ... }}: set, for, if, elif, macro, a macro's call and its arguments,
//   since all of them place, size or switch shapes. Two things are left out,
//   being colour or words: the text table (`set t = {...}`) and whatever
//   stands inside a colour attribute (fill, stroke, color, stop-color,
//   flood-color), expressions included.
// Colours are not geometry: inside what is recorded, every var(--token) and
// currentColor reads as one placeholder, so a token can change freely. Fill,
// stroke, opacity, class, font family and the words are not recorded.
//
// The files are the .njk files found under DIRS on disk (or, with --from,
// in that commit): the test lists them the same way, so a new drawing is
// recorded as soon as this script runs.
//
// The home page's diagrams live inside src/_includes/home.njk: only its
// <svg> elements named by a <title> id are recorded (#rc-title, #id-title).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const RECORD = "tests/fixtures/figure-geometry.json";
export const DIRS = ["src/_includes/diagrams", "src/_includes/docs/figures"];
export const HOME = { file: "src/_includes/home.njk", titles: ["rc-title", "id-title"] };

const GEOMETRY = new Set(
  (
    "d points x y x1 y1 x2 y2 dx dy width height cx cy r rx ry transform viewBox refX refY markerWidth " +
    "markerHeight orient stroke-width stroke-dasharray stroke-linecap stroke-linejoin marker-start " +
    "marker-mid marker-end text-anchor font-size dominant-baseline style"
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

const COLOUR = /(^|\s)(fill|stroke|color|stop-color|flood-color)="/g;

// The end of a Nunjucks construct starting at i ({{ or {%), past its closer.
const pastNunjucks = (src, i) => {
  const end = src.indexOf(src[i + 1] === "{" ? "}}" : "%}", i + 2);
  return end < 0 ? src.length : end + 2;
};

// The source with every colour attribute's value emptied, expressions inside
// it included (a `"` inside {{ }} or {% %} does not end the value).
export function withoutColour(src) {
  let out = "";
  let last = 0;
  for (const m of src.matchAll(COLOUR)) {
    const from = m.index + m[0].length;
    if (from < last) continue;
    let j = from;
    while (j < src.length && src[j] !== '"') {
      j = src.startsWith("{{", j) || src.startsWith("{%", j) ? pastNunjucks(src, j) : j + 1;
    }
    out += src.slice(last, from);
    last = j;
  }
  return out + src.slice(last);
}

/** The lines that stand for the geometry of one template's source. */
export function geometryLines(source) {
  const src = withoutColour(source.replace(/\{#[\s\S]*?#\}/g, ""));
  const lines = [];
  // The tags first, then the statements and outputs, each in source order.
  for (const tag of tags(src)) {
    const name = /^<([\w:-]+)/.exec(tag)[1];
    const attrs = [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].filter(([, a]) => GEOMETRY.has(a));
    if (attrs.length) lines.push(`<${name} ${attrs.map(([, a, v]) => `${a}="${colourless(v)}"`).join(" ")}>`);
  }
  for (let i = src.search(/\{[{%]/); i >= 0; ) {
    const end = pastNunjucks(src, i);
    const part = src.slice(i, end);
    if (!/^\{%-?\s*set\s+t\s*=\s*\{/.test(part)) lines.push(colourless(part));
    const next = src.slice(end).search(/\{[{%]/);
    i = next < 0 ? -1 : end + next;
  }
  return lines;
}

/** The .njk files under DIRS, as the site has them on disk. */
export function drawingFiles(root = ".") {
  return DIRS.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true })
      .map((f) => join(dir, String(f)).replaceAll("\\", "/"))
      .filter((f) => f.endsWith(".njk")),
  ).sort();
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
    : drawingFiles();
  const read = ref ? (p) => git("show", `${ref}:${p}`) : (p) => readFileSync(p, "utf8");
  const record = recordOf(files, read);
  writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${RECORD}: ${Object.keys(record).length} drawings${ref ? ` from ${ref}` : ""}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
