import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, cp, mkdtemp, readdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { buildSite } from "./helpers/build.js";
import { withSite } from "./helpers/site.js";
import { iconSvg, pictoSvg, verifyCovers, verifyDesign } from "../lib/design.js";
import { SERVED_ICONS, SERVED_MASCOT } from "../eleventy.config.js";

// A throwaway page that runs `body` through Nunjucks, at /_design/.
const page = (body) => `---\npermalink: /_design/index.html\n---\n<!doctype html>\n<html lang="en"><body>\n${body}\n</body></html>\n`;
const TEST_PAGE = "_design.njk";

// One build of src/, shared by the tests that read the served site.
let built;
const site = () => (built ??= buildSite());

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

// A temporary copy of design/, covers/*.json and covers/dist/, for the tests
// that break one file.
async function withCopy(fn) {
  const root = await mkdtemp(join(tmpdir(), "nakocorp-design-"));
  try {
    await cp("design", join(root, "design"), { recursive: true });
    await cp("covers", join(root, "covers"), { recursive: true });
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("design/ matches its manifest, file for file", () => {
  assert.deepEqual(verifyDesign(), []);
});

test("covers/dist matches its manifest and was drawn with this design copy", () => {
  assert.deepEqual(verifyCovers(), []);
});

test("a changed file, a missing file and an extra file are each named", async () => {
  await withCopy(async (root) => {
    assert.deepEqual(verifyDesign(root), []);
    assert.deepEqual(verifyCovers(root), []);
    // The Finder's litter is never a problem.
    await writeFile(join(root, "design", ".DS_Store"), "");
    await writeFile(join(root, "covers", "dist", ".DS_Store"), "");
    assert.deepEqual(verifyDesign(root), []);
    assert.deepEqual(verifyCovers(root), []);

    await appendFile(join(root, "design/web/sky.css"), "\n");
    await unlink(join(root, "design/art/pictograms/relay-icon.svg"));
    await writeFile(join(root, "design/art/extra.svg"), "<svg/>");
    const design = verifyDesign(root);
    assert.equal(design.length, 3, design.join("\n"));
    for (const name of ["design/web/sky.css", "design/art/pictograms/relay-icon.svg", "design/art/extra.svg"])
      assert.ok(design.some((m) => m.includes(name)), `${name} in ${design.join("\n")}`);

    await appendFile(join(root, "covers/dist/default.en.html"), "\n");
    await unlink(join(root, "covers/dist/default.still-ink.svg"));
    await writeFile(join(root, "covers/dist/extra.html"), "");
    await appendFile(join(root, "covers/default.json"), "\n");
    const covers = verifyCovers(root);
    assert.equal(covers.length, 4, covers.join("\n"));
    for (const name of ["covers/dist/default.en.html", "covers/dist/default.still-ink.svg", "covers/dist/extra.html", "covers/default.json"])
      assert.ok(covers.some((m) => m.includes(name)), `${name} in ${covers.join("\n")}`);
  });
});

test("a description saved with a byte-order mark and CRLF line endings is the same description", async () => {
  await withCopy(async (root) => {
    const file = join(root, "covers/default.json");
    const text = await readFile(file, "utf8");
    await writeFile(file, `﻿${text.replace(/\n/g, "\r\n")}`);
    assert.deepEqual(verifyCovers(root), []);
  });
});

test("covers drawn with another design copy, a cover not drawn and a cover whose description is gone are each named", async () => {
  await withCopy(async (root) => {
    await appendFile(join(root, "design/manifest.json"), "\n");
    let covers = verifyCovers(root);
    assert.equal(covers.length, 1, covers.join("\n"));
    assert.match(covers[0], /design\/manifest\.json/);

    await rm(join(root, "design"), { recursive: true });
    await cp("design", join(root, "design"), { recursive: true });
    await cp(join(root, "covers/default.json"), join(root, "covers/new-article.json"));
    await rm(join(root, "covers/default.json"));
    covers = verifyCovers(root);
    assert.ok(covers.some((m) => m.includes("covers/new-article.json")), covers.join("\n"));
    assert.ok(covers.some((m) => m.includes("covers/default.json")), covers.join("\n"));
  });
});

test("the message says which command repairs it", async () => {
  await withCopy(async (root) => {
    await appendFile(join(root, "design/web/tokens.css"), "\n");
    await appendFile(join(root, "covers/dist/default.fr.html"), "\n");
    const [design] = verifyDesign(root);
    assert.match(design, /node design\/scripts\/sync\.mjs website <site clone> --into design/);
    const [cover] = verifyCovers(root);
    assert.match(cover, /node design\/scripts\/covers\.mjs <site clone>/);
    // A missing manifest is named too, with its command.
    await rm(join(root, "design/manifest.json"));
    await rm(join(root, "covers/dist/manifest.json"));
    assert.match(verifyDesign(root).join("\n"), /design\/manifest\.json[\s\S]*sync\.mjs/);
    assert.match(verifyCovers(root).join("\n"), /covers\/dist\/manifest\.json[\s\S]*covers\.mjs/);
  });
});

test("sky: the fragment is inlined once; asked twice on a page, the build fails naming the page and the scene", async () => {
  const once = page(`{% sky "quiet", "en" %}\n{% sky "route", "en", "hero" %}\n{% cover "default", "fr" %}`);
  await withSite({ [TEST_PAGE]: once }, async (out) => {
    const html = await readFile(join(out, "_design/index.html"), "utf8");
    const figures = [...html.matchAll(/<figure class="sky-figure" data-sky="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(figures, ["quiet-en", "route-hero-en", "cover-default-fr"]);
  });
  // The default cover asked twice, the second time through an article that
  // has no description of its own, is still the same fragment.
  for (const [twice, scene] of [
    [`{% sky "quiet", "en" %}{% sky "quiet", "en" %}`, '"quiet-en"'],
    [`{% cover "default", "en" %}{% cover "no-such-article", "en" %}`, '"cover-default-en"'],
  ]) {
    await assert.rejects(withSite({ [TEST_PAGE]: page(twice) }, async () => {}), (error) => {
      const all = collect(error);
      assert.ok(all.includes(TEST_PAGE) && all.includes(scene), all);
      return true;
    });
  }
});

test("sky, cover, icon, picto: an unknown name fails the build naming the file looked for", async () => {
  for (const [tag, file] of [
    [`{% sky "no-such-scene", "en" %}`, "design/art/scenes/no-such-scene.en.html"],
    [`{% cover "default", "de" %}`, "covers/dist/default.de.html"],
    [`{% icon "no-such-icon", 24 %}`, "design/art/pictograms/no-such-icon-icon.svg"],
    [`{% picto "no-such-picto" %}`, "design/art/pictograms/no-such-picto.svg"],
  ]) {
    await assert.rejects(withSite({ [TEST_PAGE]: page(tag) }, async () => {}), (error) => {
      const all = collect(error);
      assert.ok(all.includes(file), `${tag}: ${all}`);
      return true;
    });
  }
});

test("icon: size 16 throws; relay as a control's icon throws", () => {
  assert.throws(() => iconSvg("key", 16), /12, 24 or 36/);
  for (const name of ["relay", "phone"]) {
    assert.throws(() => iconSvg(name, 24, { control: true }), new RegExp(name));
    assert.match(iconSvg(name, 24), /^<svg[^>]* class="icon"/);
  }
  for (const size of [12, 24, 36]) {
    const svg = iconSvg("key", size, { control: true });
    assert.match(svg, new RegExp(`width="${size}" height="${size}"`));
    assert.match(svg, /fill="currentColor"/);
  }
  const picto = pictoSvg("key");
  assert.match(picto, /^<svg[^>]* class="picto"/);
  assert.match(picto, /width="48" height="48"/);
});

test("the built site serves the three design files, the stills and the listed icon and mascot files, and nothing else from design/ or covers/", async () => {
  const out = await site();
  const scenes = (await readdir("design/art/scenes")).filter((f) => /\.still-(paper|ink)\.svg$/.test(f));
  const covers = (await readdir("covers/dist")).filter((f) => /\.still-(paper|ink)\.svg$/.test(f));
  assert.ok(scenes.length >= 14 && covers.length >= 2);
  const expected = [
    "tokens.css",
    "sky.css",
    "sky.js",
    ...scenes.map((f) => `stills/${f}`),
    ...SERVED_ICONS.map((name) => `icons/${name}-icon.svg`),
    ...SERVED_MASCOT.flatMap((pose) => [`mascot/${pose}-paper.svg`, `mascot/${pose}-ink.svg`]),
  ].sort();
  assert.deepEqual((await listFiles(join(out, "assets/design"))).sort(), expected);
  assert.deepEqual((await listFiles(join(out, "assets/covers"))).sort(), covers.sort());
  // Served as they are.
  for (const [served, source] of [
    ["assets/design/tokens.css", "design/web/tokens.css"],
    ["assets/design/sky.js", "design/web/sky.js"],
    [`assets/design/stills/${scenes[0]}`, `design/art/scenes/${scenes[0]}`],
    [`assets/covers/${covers[0]}`, `covers/dist/${covers[0]}`],
  ])
    assert.equal(await readFile(join(out, served), "utf8"), await readFile(source, "utf8"), served);
  for (const dir of ["design", "covers", "assets/blog/tokens.css"]) assert.ok(!existsSync(join(out, dir)), dir);
});

test("still and coverStill give the served URL of a still, and fail for one that does not exist", async () => {
  const body = `{{ "quiet" | still("paper") }}|{{ "default" | coverStill("ink") }}|{{ "no-cover-yet" | coverKey(undefined) | coverStill("paper") }}|{{ "anything" | coverKey("default") }}`;
  await withSite({ [TEST_PAGE]: page(body) }, async (out) => {
    const html = await readFile(join(out, "_design/index.html"), "utf8");
    assert.ok(
      html.includes("/assets/design/stills/quiet.still-paper.svg|/assets/covers/default.still-ink.svg|/assets/covers/default.still-paper.svg|default"),
      html,
    );
  });
  await assert.rejects(withSite({ [TEST_PAGE]: page(`{{ "quiet" | still("sepia") }}`) }, async () => {}), (error) => {
    assert.ok(collect(error).includes("design/art/scenes/quiet.still-sepia.svg"), collect(error));
    return true;
  });
});

test("no page links /assets/blog/tokens.css; every page that links a stylesheet links /assets/design/tokens.css first", async () => {
  const out = await site();
  const pages = (await listFiles(out)).filter((f) => f.endsWith(".html"));
  let linking = 0;
  for (const file of pages) {
    const html = await readFile(join(out, file), "utf8");
    assert.ok(!html.includes("/assets/blog/tokens.css"), file);
    const first = /<link rel="stylesheet" href="([^"]+)"/.exec(html)?.[1];
    if (!first) continue;
    linking++;
    assert.equal(first, "/assets/design/tokens.css", file);
  }
  assert.ok(linking > 20, `${linking} pages link a stylesheet`);
});

test("design/ART-LICENSE.md and covers/dist/ART-LICENSE.md exist", () => {
  for (const file of ["design/ART-LICENSE.md", "covers/dist/ART-LICENSE.md"]) {
    assert.ok(existsSync(file), file);
  }
});

// Every message of an error and of its causes, for the assertions on a failed build.
function collect(error) {
  const parts = [];
  for (let e = error; e; e = e.originalError ?? e.cause) parts.push(String(e.message));
  return parts.join("\n");
}
