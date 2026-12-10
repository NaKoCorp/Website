// The documentation: each Barking release's `docs/` tree, cached at
// `<dir>/<X.Y>/docs/` next to `<dir>/<X.Y>/release.json`, loaded and checked.
//
// A release is all or nothing: a page missing in one language, a page the
// toc does not list, or a page without a title fails the build rather than
// shipping a half-translated or orphaned page.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { load as loadYaml } from "js-yaml";

const LANGS = ["en", "fr"];
const VERSION_DIR = /^\d+\.\d+$/;

const byVersionDesc = (a, b) => {
  const [a1, a2] = a.split(".").map(Number);
  const [b1, b2] = b.split(".").map(Number);
  return b1 - a1 || b2 - a2;
};

/** "cli" + "index" -> "cli"; "cli" + "sync" -> "cli/sync". */
const pagePath = (section, name) => (name === "index" ? section : `${section}/${name}`);

/** Every markdown file under `dir`, as paths relative to it, sorted. */
function markdownFiles(dir, base = "") {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? markdownFiles(join(dir, e.name), `${base}${e.name}/`)
        : e.name.endsWith(".md")
          ? [`${base}${e.name}`]
          : [],
    )
    .sort();
}

function readToc(version, root) {
  const file = join(root, "docs", "toc.yml");
  if (!existsSync(file)) throw new Error(`docs ${version}: missing toc.yml`);
  const sections = loadYaml(readFileSync(file, "utf8"))?.sections;
  if (!Array.isArray(sections)) throw new Error(`docs ${version}: toc.yml has no sections`);
  return sections.map((s) => {
    if (typeof s?.id !== "string" || !Array.isArray(s.pages) || !s.pages.includes("index")) {
      throw new Error(`docs ${version}: toc.yml section needs an id and an index page`);
    }
    return { id: s.id, pages: s.pages };
  });
}

function readPage(version, root, lang, rel) {
  const sourcePath = `docs/${lang}/${rel}`;
  let parsed;
  try {
    parsed = matter(readFileSync(join(root, sourcePath), "utf8"));
  } catch (e) {
    // gray-matter's YAML error names neither the file nor the docs version.
    throw new Error(`docs ${version}: ${lang}/${rel}: invalid front matter (${e.reason || e.message})`);
  }
  const { data, content } = parsed;
  for (const key of ["title", "description"]) {
    if (typeof data[key] !== "string" || !data[key].trim()) {
      throw new Error(`docs ${version}: ${lang}/${rel}: missing ${key}`);
    }
  }
  return { title: data.title, description: data.description, body: content.trim(), sourcePath };
}

function loadVersion(id, root, release, latest) {
  const sections = readToc(id, root);
  const expected = new Set();
  for (const s of sections) {
    for (const name of s.pages) expected.add(`${s.id}/${name}.md`);
  }

  for (const rel of expected) {
    for (const lang of LANGS) {
      if (!existsSync(join(root, "docs", lang, rel))) {
        throw new Error(`docs ${id}: missing ${lang}/${rel}`);
      }
    }
  }
  for (const lang of LANGS) {
    for (const rel of markdownFiles(join(root, "docs", lang))) {
      if (!expected.has(rel)) throw new Error(`docs ${id}: not in toc.yml: ${lang}/${rel}`);
    }
  }

  const pages = [];
  const toc = [];
  for (const s of sections) {
    const entries = s.pages.map((name) => ({
      name,
      path: pagePath(s.id, name),
      byLang: Object.fromEntries(
        LANGS.map((l) => [l, readPage(id, root, l, `${s.id}/${name}.md`)]),
      ),
    }));
    const titles = (e) => Object.fromEntries(LANGS.map((l) => [l, e.byLang[l].title]));
    const index = entries.find((e) => e.name === "index");
    toc.push({
      id: s.id,
      titles: titles(index),
      pages: entries.map((e) => ({ path: e.path, titles: titles(e) })),
    });
    for (const e of entries) {
      for (const lang of LANGS) {
        pages.push({
          version: id,
          release,
          latest,
          lang,
          path: e.path,
          section: s.id,
          title: e.byLang[lang].title,
          description: e.byLang[lang].description,
          body: e.byLang[lang].body,
          prev: null,
          next: null,
          versionsWithPage: [],
          sourcePath: e.byLang[lang].sourcePath,
        });
      }
    }
  }

  // prev/next follow toc order across all sections, per language.
  for (const lang of LANGS) {
    const ordered = pages.filter((p) => p.lang === lang);
    const link = (p) => (p ? { path: p.path, title: p.title } : null);
    ordered.forEach((p, i) => {
      p.prev = link(ordered[i - 1]);
      p.next = link(ordered[i + 1]);
    });
  }
  return { pages, toc };
}

export function loadDocs(dir) {
  if (!existsSync(dir)) return { versions: [], pages: [], toc: {}, renders: [], homes: [] };
  const ids = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && VERSION_DIR.test(e.name))
    .map((e) => e.name)
    .sort(byVersionDesc);

  const versions = [];
  const pages = [];
  const toc = {};
  for (const id of ids) {
    const root = join(dir, id);
    const releaseFile = join(root, "release.json");
    if (!existsSync(releaseFile)) throw new Error(`docs ${id}: missing release.json`);
    const release = JSON.parse(readFileSync(releaseFile, "utf8")).version;
    if (typeof release !== "string") throw new Error(`docs ${id}: release.json has no version`);
    const latest = versions.length === 0;
    const loaded = loadVersion(id, root, release, latest);
    versions.push({ id, release, latest });
    pages.push(...loaded.pages);
    toc[id] = loaded.toc;
  }

  for (const p of pages) {
    p.versionsWithPage = versions
      .filter((v) => pages.some((q) => q.version === v.id && q.lang === p.lang && q.path === p.path))
      .map((v) => v.id);
  }
  return { versions, pages, toc, ...outputs(versions, pages) };
}

const otherLang = (lang) => (lang === "en" ? "fr" : "en");

/**
 * What the site writes: `renders`, one entry per page and URL, and `homes`,
 * one per version and language. The latest release is written twice, at its
 * unversioned URL and under its id; both copies are canonical to the first.
 * Older releases are written once, `noindex`, with a link to the latest.
 */
function outputs(versions, pages) {
  const latest = versions[0];
  const has = (v, lang, path) => path === "" || pages.some((p) => p.version === v.id && p.lang === lang && p.path === path);
  // `v` is the version as the URLs of this copy address it.
  const entry = (version, v, lang, path) => {
    const canonical = (l) => urlFor(version, l, path);
    return {
      url: urlFor(v, lang, path),
      versioned: v.latest !== version.latest,
      canonicalUrl: canonical(lang),
      robots: version.latest ? null : "noindex",
      alternates: ["en", "fr"].map((l) => ({ lang: l, url: canonical(l) })),
      twinUrl: urlFor(v, otherLang(lang), path),
      latestUrl: version.latest ? null : urlFor(latest, lang, has(latest, lang, path) ? path : ""),
      versionLinks: versions.map((t) => ({
        ...t,
        url: urlFor(t, lang, has(t, lang, path) ? path : ""),
        current: t.id === version.id,
      })),
    };
  };
  const copies = (version) =>
    version.latest ? [version, { id: version.id, latest: false }] : [version];

  const renders = pages.flatMap((p) => {
    const version = versions.find((v) => v.id === p.version);
    return copies(version).map((v) => ({ ...p, ...entry(version, v, p.lang, p.path) }));
  });
  const homes = versions.flatMap((version) =>
    ["en", "fr"].flatMap((lang) =>
      copies(version).map((v) => ({
        version: version.id,
        release: version.release,
        latest: version.latest,
        lang,
        ...entry(version, v, lang, ""),
      })),
    ),
  );
  return { renders, homes };
}

/**
 * Address of a documentation page. The latest release lives at
 * `/<lang>/docs/<path>/`, any other at `/<lang>/docs/<id>/<path>/`; the docs
 * home has the empty path. `hash` is given without the `#`.
 */
export function urlFor(version, lang, path, hash) {
  const parts = [lang, "docs"];
  if (!version.latest) parts.push(version.id);
  if (path) parts.push(path);
  return `/${parts.join("/")}/${hash ? `#${hash}` : ""}`;
}

/**
 * The first `n` pages of a section after its index, for a card of the docs
 * home. When the section has fewer, the pages named in `fill` (paths from
 * any section of `toc`) make up the count, so every card lists as many.
 */
export function leadPages(toc, id, n, fill = []) {
  const section = toc.find((s) => s.id === id);
  if (!section) return [];
  const leads = section.pages.filter((p) => p.path !== section.id).slice(0, n);
  for (const path of fill) {
    if (leads.length >= n) break;
    const page = toc.flatMap((s) => s.pages).find((p) => p.path === path);
    if (page && !leads.includes(page)) leads.push(page);
  }
  return leads;
}

/**
 * Pixel size of a PNG, GIF or JPEG file, read from its header, for the
 * width and height of a screenshot; null for a missing or other file.
 */
export function imageSize(file) {
  let b;
  try {
    b = readFileSync(file);
  } catch {
    return null;
  }
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47) {
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (b.length >= 10 && b.toString("latin1", 0, 3) === "GIF") {
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // Walk the segments to the first start-of-frame (SOF0-SOF15 but DHT,
    // JPG and DAC), which holds height then width.
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}
