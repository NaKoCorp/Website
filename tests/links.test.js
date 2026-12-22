import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";
import { servedSource } from "../eleventy.config.js";

// Internal link check (design spec §5.9): every internal href/src of the built
// HTML must resolve to a file of the output. The build is the real src/ with
// drafts shown, plus a published EN/FR pair.
const article = (title) =>
  `---\ntitle: ${title}\ndescription: d\ndate: 2026-01-01\ntranslationKey: links\ntags: []\nbarking: true\n---\nBody ${title}, see [the list](/en/blog/).\n`;
const files = { "en/blog/links.md": article("Links"), "fr/blog/liens.md": article("Liens") };

// withSite leaves these out of its input (helpers/site.js); Eleventy copies
// them from src/ as-is, so a link to them is checked against src/.
const PASSTHROUGH = ["/CNAME", "/assets/"];

const exists = (p) => access(p).then(() => true, () => false);

// Absolute URLs (any scheme, or protocol-relative) and fragment-only links are
// not internal.
const isInternal = (url) => url !== "" && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);

// The page's URL path for a file of the output: en/blog/index.html -> /en/blog/.
const pagePath = (file) => "/" + file.replace(/index\.html$/, "");

// Fira Code is copied from the package, not from src/ (eleventy.config.js).
const FONTS = "/assets/blog/fonts/";
const RECEIPTS = "/finances/receipts/";

async function resolves(out, url) {
  const path = decodeURI(url);
  if (path.startsWith(FONTS))
    return exists(join("node_modules/@fontsource/fira-code/files", path.slice(FONTS.length)));
  // What design/ and covers/dist/ give is served for the real site only
  // (eleventy.config.js): a link to it resolves when the real build serves it.
  if (path.startsWith("/assets/design/") || path.startsWith("/assets/covers/")) {
    const source = servedSource(path);
    return source !== null && exists(source);
  }
  const candidates = path.endsWith("/") ? [path + "index.html"] : [path, path + "/index.html"];
  for (const candidate of candidates) {
    // The ledger's receipts are copied from finances/ at the repo root, for
    // the real site only (eleventy.config.js).
    if (candidate.startsWith(RECEIPTS)) return exists(join("finances/receipts", candidate.slice(RECEIPTS.length)));
    const root = PASSTHROUGH.some((p) => candidate === p || candidate.startsWith(p)) ? "src" : out;
    if (await exists(join(root, candidate))) return true;
  }
  return false;
}

test("every internal link and resource of the built pages resolves", async () => {
  // The homepage links the docs unconditionally: build them from the fixture.
  const previous = process.env.BARKING_DOCS_DIR;
  process.env.BARKING_DOCS_DIR = "tests/fixtures/docs";
  const broken = [];
  let checked = 0;
  try {
    await withSite(
      files,
      async (out) => {
        const pages = (await readdir(out, { recursive: true })).filter((f) => f.endsWith(".html"));
        assert.ok(pages.includes(join("en", "blog", "style-guide", "index.html")), "drafts are built");
        assert.ok(pages.includes("index.html") && pages.includes(join("fr", "index.html")), "the homepages are built");
        const sources = pages.map((f) => ({ file: f, path: join(out, f) }));
        for (const { file, path } of sources) {
          const html = await readFile(path, "utf8");
          // A srcset lists candidates ("url 2x, url"): each URL is a resource
          // (the dark stills of the not-found page and the blog index).
          const urls = [...html.matchAll(/\s(href|src|srcset)="([^"]*)"/g)].flatMap(([, attr, value]) =>
            attr === "srcset" ? value.split(",").map((c) => c.trim().split(/\s+/)[0]) : [value],
          );
          for (const raw of urls) {
            if (!isInternal(raw)) continue;
            // Relative links resolve against the page; the query and fragment go.
            const url = new URL(raw, `https://site${pagePath(file.split("\\").join("/"))}`).pathname;
            checked++;
            if (!(await resolves(out, url))) broken.push(`${file}: ${raw}`);
          }
        }
      },
      { drafts: true },
    );
  } finally {
    if (previous === undefined) delete process.env.BARKING_DOCS_DIR;
    else process.env.BARKING_DOCS_DIR = previous;
  }
  assert.ok(checked > 20, `only ${checked} links checked`);
  assert.deepEqual(broken, []);
});
