import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DIRS, RECORD, recordOf } from "../scripts/figure-geometry.js";

// Diagrams and figures change colour with the identity, never shape: what
// scripts/figure-geometry.js reads as their geometry (coordinates, sizes,
// paths, transforms, view boxes, strokes' widths and dashes, the loops that
// place them) must equal the committed record, file by file.
const files = DIRS.flatMap((dir) =>
  readdirSync(dir, { recursive: true }).map((f) => join(dir, String(f)).replaceAll("\\", "/")),
);
const recorded = JSON.parse(readFileSync(RECORD, "utf8"));
const today = recordOf(files, (p) => readFileSync(p, "utf8"));
const AGAIN = `if the change is meant, record it again: node scripts/figure-geometry.js`;

test("diagrams and figures: geometry unchanged (each file's path data equals the committed record)", () => {
  for (const [path, { sha256 }] of Object.entries(recorded)) {
    assert.ok(today[path], `${path}: in the record, not in the site; ${AGAIN}`);
    assert.equal(today[path].sha256, sha256, `${path}: its geometry changed; ${AGAIN}`);
  }
  for (const path of Object.keys(today)) {
    assert.ok(recorded[path], `${path}: not in the record; ${AGAIN}`);
  }
});
