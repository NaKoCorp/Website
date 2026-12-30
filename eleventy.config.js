import { join, relative } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { IdAttributePlugin } from "@11ty/eleventy";
import syntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import { feedPlugin } from "@11ty/eleventy-plugin-rss";
import { checkTranslations } from "./lib/translations.js";
import { scrollRegions } from "./lib/blog-data.js";
import { formatDollars, formatEuros, formatMonth, formatOriginal } from "./lib/finances.js";
import { formatDate, formatDateTime, isoDay, readingTime, labels } from "./lib/i18n.js";
import { countryName, formatUptime } from "./lib/network.js";
import nunjucks from "nunjucks";
import MarkdownIt from "markdown-it";
import { imageSize, leadPages, loadDocs, urlFor } from "./lib/docs.js";
import { createDocsMarkdown, pageHeadings, renderDocBody } from "./lib/docs-render.js";
import {
  coverFragment,
  coverKeyOf,
  coverStill,
  iconSvg,
  pictoSvg,
  sceneFragment,
  sceneStill,
} from "./lib/design.js";

const DEFAULT_INPUT = "src";

// Files of design/ a page points at rather than inlines, served under
// /assets/design/: the pixel icons by name, the mascot by pose (its Paper and
// Ink files). Everything else of design/ is inlined by a shortcode.
// The icons: the markers of blog.css's status lists (.is-done, .is-planned,
// .is-limit), and of the home page (site.css): its checks, its threats and
// the join of its post-quantum figure.
export const SERVED_ICONS = ["arrow", "check", "clock", "cross", "warning"];
// The mascot: Blanche on the pages that stand alone (/card/, /node/, a page
// that moved, /blog/), one still picture each.
export const SERVED_MASCOT = ["attentive"];

const STILL = /^[a-z0-9]+(-[a-z0-9]+)*\.still-(paper|ink)\.svg$/;
const stillsOf = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => STILL.test(name)) : []);

// Everything the real build serves from design/ and covers/: its URL and the
// file it is copied from. The passthrough copy and the link test both read it.
export function servedFiles() {
  return [
    ...["tokens.css", "sky.css", "sky.js"].map((name) => [`/assets/design/${name}`, `design/web/${name}`]),
    ...stillsOf("design/art/scenes").map((name) => [`/assets/design/stills/${name}`, `design/art/scenes/${name}`]),
    ...stillsOf("covers/dist").map((name) => [`/assets/covers/${name}`, `covers/dist/${name}`]),
    ...SERVED_ICONS.map((name) => [`/assets/design/icons/${name}-icon.svg`, `design/art/pictograms/${name}-icon.svg`]),
    ...SERVED_MASCOT.flatMap((pose) =>
      ["paper", "ink"].map((theme) => [`/assets/design/mascot/${pose}-${theme}.svg`, `design/art/mascot/${pose}-${theme}.svg`]),
    ),
  ].map(([url, source]) => ({ url, source }));
}

// The file a served URL is copied from, or null when the build does not serve it.
export function servedSource(url) {
  return servedFiles().find((file) => file.url === url)?.source ?? null;
}

export default function (eleventyConfig) {
  // For programmatic builds (the test helper) the `dir` returned below would
  // override the constructor's input and output, so both are derived from what
  // Eleventy already knows. For a plain `eleventy` run it reports "./" as the
  // input at this point (nothing given), so fall back to the default; the
  // output then resolves to the default `_site`.
  const given = eleventyConfig.directories.input;
  const input = given === "./" ? DEFAULT_INPUT : given;
  const output = eleventyConfig.directories.output;

  // Passthrough sources are resolved from the working directory.
  const from = relative(process.cwd(), input);
  eleventyConfig.addPassthroughCopy({
    [join(from, "assets")]: "assets",
    [join(from, "CNAME")]: "CNAME",
    // apple-app-site-association: the universal links of the Barking app
    // (/card/, /node/). The Pages upload keeps it (include-hidden-files).
    [join(from, ".well-known")]: ".well-known",
  });
  // The anonymized invoices of the public ledger (finances/README.md), for
  // the real site only: fixture builds in tests have no use for them, and a
  // copy still running when such a build fails races its cleanup.
  if (from === DEFAULT_INPUT) eleventyConfig.addPassthroughCopy({ "finances/receipts": "finances/receipts" });
  // The signed list of Barking relays (README, Relay list), for the real site
  // only, like the receipts.
  if (from === DEFAULT_INPUT) eleventyConfig.addPassthroughCopy({ "relays/list.json": "relays/list.json" });
  // Self-hosted Fira Code for every page. The package lives at the repo root,
  // whatever the input directory.
  eleventyConfig.addPassthroughCopy({
    "node_modules/@fontsource/fira-code/files/fira-code-latin-{400,500,600}-normal.woff2":
      "assets/blog/fonts",
  });
  // The foundation's copy and the drawn covers sit outside src/: only what a
  // page loads is served, as the tools wrote it. design/ and covers/ are
  // written by Barking-Cloud's sync.mjs and covers.mjs (README, Design). For
  // the real site only, like the receipts: a copy still running when a
  // fixture build fails races its cleanup.
  if (from === DEFAULT_INPUT)
    eleventyConfig.addPassthroughCopy(
      Object.fromEntries(servedFiles().map(({ url, source }) => [source, url.slice(1)])),
    );

  // Prism classes at build time (no client JS); blog.css colours the tokens.
  eleventyConfig.addPlugin(syntaxHighlight);

  // Ids on h2/h3 so a section can be linked (design spec §5.6). Existing ids
  // are matched too, so a heading never takes an id already on the page, and
  // two equal ids fail the build.
  // A soft hyphen (a syllable break written into a heading) is not part of
  // its id.
  const slugify = eleventyConfig.getFilter("slugify");
  eleventyConfig.addPlugin(IdAttributePlugin, {
    selector: "[id],h2,h3",
    slugify: (text) => slugify(text.replace(/\u00ad/g, "")),
  });

  // Newest first, to the second: `date` may carry a time, so two articles
  // published the same day keep their order.
  const byDateDesc = (a, b) => b.date - a.date;
  const isArticle = (item) => item.data.layout === "layouts/article.njk";
  const articles = (api) => api.getAll().filter(isArticle);

  eleventyConfig.addCollection("posts", (api) => {
    const all = articles(api).sort(byDateDesc);
    // An update can't predate the article: that is a typo in the frontmatter.
    // Compared by day, since an update dated without a time is midnight.
    const backdated = all.filter(
      (item) => item.data.updated && isoDay(new Date(item.data.updated)) < isoDay(item.date),
    );
    if (backdated.length)
      throw new Error(
        backdated.map((item) => `${item.inputPath}: updated is before date`).join("\n"),
      );
    // Drafts never count as a translation: only published pages are checked.
    checkTranslations(
      all
        .filter((item) => !item.data.draft)
        .map((item) => ({
        lang: item.data.lang,
        translationKey: item.data.translationKey,
        draft: false,
        inputPath: item.inputPath,
      })),
    );
    return all;
  });
  // Standalone pages (privacy policy, support, network map), for the sitemap.
  const standalone = new Set(["layouts/page.njk", "layouts/network.njk"]);
  eleventyConfig.addCollection("pages", (api) =>
    api
      .getAll()
      .filter((item) => standalone.has(item.data.layout))
      .sort((a, b) => a.url.localeCompare(b.url)),
  );
  for (const lang of ["en", "fr"]) {
    eleventyConfig.addCollection(`posts_${lang}`, (api) =>
      // Unpublished drafts are already excluded from collections (blog-data.js);
      // with BLOG_DRAFTS=1 they are listed.
      articles(api)
        .filter((item) => item.data.lang === lang)
        .sort(byDateDesc),
    );
  }

  // Feeds and the sitemap list published articles only, even with BLOG_DRAFTS=1.
  // A feed entry is dated by its last update when it has one.
  const published = (item) => !item.data.draft;
  // An update without a time can fall before a same-day publication time:
  // the entry then keeps the later of the two.
  const feedEntry = (item) => {
    const updated = item.data.updated && new Date(item.data.updated);
    return updated && updated > item.date ? Object.create(item, { date: { value: updated } }) : item;
  };
  eleventyConfig.addCollection("published_posts", (api) =>
    articles(api).filter(published).sort(byDateDesc),
  );
  for (const lang of ["en", "fr"]) {
    eleventyConfig.addCollection(`feed_posts_${lang}`, (api) =>
      articles(api)
        .filter((item) => item.data.lang === lang && published(item))
        .sort(byDateDesc)
        .map(feedEntry),
    );
  }
  const feeds = { en: "NakoCorp blog", fr: "Blog NakoCorp" };
  // Each language gets an Atom feed (feed.xml) and the same entries as RSS 2.0
  // (rss.xml) for the readers that only take RSS.
  const formats = { atom: "feed.xml", rss: "rss.xml" };
  for (const [lang, title] of Object.entries(feeds)) {
    for (const [type, file] of Object.entries(formats)) {
      eleventyConfig.addPlugin(feedPlugin, {
        type,
        outputPath: `/${lang}/${file}`,
        collection: { name: `feed_posts_${lang}`, limit: 20, sort: "descending" },
        metadata: {
          language: lang,
          title,
          subtitle: labels[lang].blogDescription,
          // The feed's id and alternate link: this language's blog list. Entry
          // URLs are root-relative, so they still resolve to the site root.
          base: `https://www.nakocorp.com/${lang}/blog/`,
          author: { name: "NakoCorp" },
        },
      });
    }
  }

  // The RSS template of @11ty/eleventy-plugin-rss 3.1.0 writes <content:encoded>
  // without declaring its namespace: declare it, so the XML stays well formed.
  eleventyConfig.addTransform("rss-content-namespace", (content, outputPath) =>
    typeof outputPath === "string" && outputPath.endsWith("/rss.xml") && !content.includes("xmlns:content=")
      ? content.replace('<rss version="2.0"', '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"')
      : content,
  );

  eleventyConfig.addFilter("formatDate", (date, lang) => formatDate(new Date(date), lang));
  // YYYY-MM-DD (the day in Paris), for <time datetime> and the sitemap: what
  // the reader sees. The full timestamp, for ordering and the article meta
  // tags, never shown.
  eleventyConfig.addFilter("isoDate", (date) => isoDay(new Date(date)));
  eleventyConfig.addFilter("euros", (cents, lang) => formatEuros(cents, lang));
  eleventyConfig.addFilter("dollars", (usd, lang) => formatDollars(usd, lang));
  eleventyConfig.addFilter("monthName", (month, lang) => formatMonth(month, lang));
  eleventyConfig.addFilter("originalAmount", (original, lang) => formatOriginal(original, lang));
  eleventyConfig.addFilter("isoTimestamp", (date) => new Date(date).toISOString());
  eleventyConfig.addFilter("readingTime", readingTime);
  // Inline Markdown in frontmatter strings (the release notes of an article):
  // code spans, emphasis and links, no block elements.
  const inlineMd = new MarkdownIt({ html: false, linkify: false, typographer: false });
  eleventyConfig.addFilter("mdInline", (text) => inlineMd.renderInline(String(text ?? "")));
  // Network page: a census time (Unix seconds), an uptime, a country name.
  eleventyConfig.addFilter("censusTime", (secs, lang) => formatDateTime(new Date(secs * 1000), lang));
  eleventyConfig.addFilter("isoDateTime", (secs) => new Date(secs * 1000).toISOString());
  eleventyConfig.addFilter("uptime", formatUptime);
  eleventyConfig.addFilter("countryName", countryName);
  eleventyConfig.addFilter("translationOf", (page, posts) =>
    (posts || []).find(
      (item) =>
        item.data.translationKey === page.data?.translationKey &&
        item.data.lang !== page.data?.lang,
    ),
  );

  // Topics of the blog list: the tags shared by at least `min` articles, but
  // not the ones every article or no public article carries, with how many
  // articles carry each, most used first, then A to Z. A rarer tag is still
  // found by the list's search.
  const notTopics = new Set(["barking", "meta"]);
  eleventyConfig.addFilter("topicCounts", (posts, min = 1) => {
    const counts = new Map();
    for (const post of posts || [])
      for (const tag of post.data.tags || [])
        if (!notTopics.has(tag)) counts.set(tag, (counts.get(tag) || 0) + 1);
    return [...counts]
      .filter(([, count]) => count >= min)
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  });

  // The body of a documentation page, from Markdown to HTML (lib/docs-render.js).
  // Never a template: Barking pages hold Go templates in their code blocks.
  const docsDir = process.env.BARKING_DOCS_DIR || ".docs-cache";
  const docsRepo = JSON.parse(readFileSync("barking-docs.json", "utf8")).repo;
  const docsMd = createDocsMarkdown();
  let docs;
  // Screenshots and other files a release's pages point at: its docs/assets,
  // served at /docs-assets/<id>/ (the `assetBase` of docsBody below).
  for (const v of (docs ??= loadDocs(docsDir)).versions) {
    const assets = join(docsDir, v.id, "docs", "assets");
    if (existsSync(assets)) {
      eleventyConfig.addPassthroughCopy({ [relative(process.cwd(), assets)]: `docs-assets/${v.id}` });
    }
  }
  const docsEnv = new nunjucks.Environment(
    new nunjucks.FileSystemLoader(join(input, "_includes")),
    { autoescape: true, noCache: true },
  );
  const docsCtx = {
    md: docsMd,
    repo: docsRepo,
    urlFor,
    pageExists: (version, lang, path) =>
      (docs ??= loadDocs(docsDir)).pages.some(
        (p) => p.version === version && p.lang === lang && p.path === path,
      ),
    fileExists: (version, repoPath) => existsSync(join(docsDir, version, repoPath)),
    // Width and height of a screenshot (lib/docs.js).
    imageSize: (version, repoPath) => imageSize(join(docsDir, version, repoPath)),
    // Figures: _includes/docs/figures/<name>.njk, null when there is none.
    figure: (name, lang) => {
      const rel = `docs/figures/${name}.njk`;
      return /^[\w-]+$/.test(name) && existsSync(join(input, "_includes", rel))
        ? docsEnv.render(rel, { lang })
        : null;
    },
  };
  eleventyConfig.addFilter("docsBody", (page) =>
    renderDocBody(page, { ...docsCtx, assetBase: `/docs-assets/${page.version}` }),
  );
  // "On this page": the h2 of a rendered body.
  eleventyConfig.addFilter("docsHeadings", pageHeadings);
  // Address of `path` in the version and language of a docs page or home.
  eleventyConfig.addFilter("docsUrl", (item, path = "") =>
    urlFor({ id: item.version, latest: item.latest }, item.lang, path),
  );
  // The first `n` pages of a toc section after its index (the home's task cards).
  eleventyConfig.addFilter("docsLeadPages", (toc, id, n, fill) => leadPages(toc, id, n, fill));
  // "Edit on GitHub" links into this repository.
  eleventyConfig.addGlobalData("docsRepo", docsRepo);

  // {% diagram "name" %} renders _includes/diagrams/<translationKey>/<name>.njk
  // with the current page's data.
  eleventyConfig.addAsyncShortcode("diagram", async function (name) {
    const key = this.ctx?.translationKey ?? this.page?.data?.translationKey;
    const rel = `diagrams/${key}/${name}.njk`;
    const file = join(input, "_includes", rel);
    if (!existsSync(file)) {
      throw new Error(`diagram "${name}" not found: expected ${file}`);
    }
    return this.env.renderString(`{% include "${rel}" %}`, this.ctx?.getAll?.() ?? this.ctx);
  });

  // Scenes, covers, pictograms and icons of the foundation (lib/design.js).
  // Every error names the page that asked. A page never shows the same live
  // scene twice in one language, hero or not (its ids would repeat): the
  // record is keyed on the page and, within it, on the scene and the
  // language, covers apart from shared scenes. One record lives as long as
  // this config function: `eleventy.before` empties it for the rebuilds of
  // --serve, but a second `new Eleventy()` in the same process (the tests)
  // empties its own record while the shortcodes that run may still be the
  // first instance's, which keep theirs. A page is therefore keyed by what
  // differs between builds when it can be: its output path.
  const onPage = (page, make) => {
    try {
      return make();
    } catch (error) {
      throw new Error(`${page?.inputPath ?? "a page"}: ${error.message}`, { cause: error });
    }
  };
  const asked = new Map();
  eleventyConfig.on("eleventy.before", () => asked.clear());
  const pageKey = (page) => page.outputPath || page.url || page.inputPath;
  const once = (page, what, fragment) => {
    // A page that writes nothing (a draft without BLOG_DRAFTS) is not
    // recorded. Its only key would be its input path, the same in every
    // build of one process, so a later build would find it already asked.
    // Skipping it is safe: no file holds its fragment, so no reader meets a
    // repeated id, and its layout's holdsScene loads nothing that is served.
    if (page.outputPath === false) return fragment;
    const key = pageKey(page);
    const seen = asked.get(key) ?? asked.set(key, new Set()).get(key);
    if (seen.has(what)) throw new Error(`the ${what} is asked twice on one page`);
    seen.add(what);
    return fragment;
  };
  // {{ page | holdsScene }}: whether this page asked for a live scene or a
  // cover, read from the same record. A layout is rendered after its page's
  // content, so layouts/base.njk loads sky.css and sky.js exactly where a
  // shortcode wrote a fragment, with no flag to keep in step.
  eleventyConfig.addFilter("holdsScene", (page) => (asked.get(pageKey(page))?.size ?? 0) > 0);
  // {% sky id, lang %}, {% sky id, lang, "hero" %}
  eleventyConfig.addShortcode("sky", function (id, lang, mode) {
    return onPage(this.page, () => {
      if (mode !== undefined && mode !== "hero") throw new Error(`sky "${id}": unknown mode "${mode}"`);
      const fragment = sceneFragment(id, lang, { hero: mode === "hero" });
      return once(this.page, `scene "${id}" (${lang})`, fragment);
    });
  });
  // {% cover key, lang %}: the default cover when the key has no description.
  eleventyConfig.addShortcode("cover", function (key, lang) {
    return onPage(this.page, () => {
      const fragment = coverFragment(key, lang);
      return once(this.page, `cover "${coverKeyOf(key)}" (${lang})`, fragment);
    });
  });
  // {% icon name, size %}, {% icon name, size, "control" %}
  eleventyConfig.addShortcode("icon", function (name, size, role) {
    return onPage(this.page, () => {
      if (role !== undefined && role !== "control") throw new Error(`icon "${name}": unknown role "${role}"`);
      return iconSvg(name, size, { control: role === "control" });
    });
  });
  // {% picto name %}
  eleventyConfig.addShortcode("picto", function (name) {
    return onPage(this.page, () => pictoSvg(name));
  });
  // {{ id | still("paper") }}, {{ key | coverStill("ink") }},
  // {{ translationKey | coverKey(cover) }}
  eleventyConfig.addFilter("still", function (id, theme) {
    return onPage(this.page, () => sceneStill(id, theme));
  });
  eleventyConfig.addFilter("coverStill", function (key, theme) {
    return onPage(this.page, () => coverStill(key, theme));
  });
  eleventyConfig.addFilter("coverKey", (translationKey, cover) => coverKeyOf(translationKey, cover));

  // An article body's sideways-scrolling blocks take the keyboard focus
  // (lib/blog-data.js).
  eleventyConfig.addFilter("scrollRegions", (html, lang) => scrollRegions(html, labels[lang] ?? labels.en));

  return {
    dir: { input, output, includes: "_includes", data: "_data" },
    // No .html templates: every page is Nunjucks, Markdown or 11ty.js.
    templateFormats: ["md", "njk", "11ty.js"],
    markdownTemplateEngine: "njk",
  };
}
