// Renders the Markdown body of a documentation page to HTML.
//
// The body is never a template: Barking pages carry `{{ .Status }}`-style Go
// templates in code blocks. Everything is done with markdown-it rules; only
// the figures (`<!-- figure: name -->`) are rendered by the caller's
// `ctx.figure`.
//
// No raw HTML: a page is Markdown, and HTML in it throws. HTML comments are the
// exception: a figure comment becomes the figure, and any other comment (an
// author's note) passes through as a comment, invisible on the page.

import { posix } from "node:path";
import { createRequire } from "node:module";
import MarkdownIt from "markdown-it";
import { iconSvg } from "./design.js";

const require = createRequire(import.meta.url);
const prismLoader = require("@11ty/eleventy-plugin-syntaxhighlight/src/PrismLoader.js");
// Lines joined with "\n", not the plugin's default <br>: a copied block
// (docs.js reads its innerText) keeps its line breaks.
const prismHighlight = require("@11ty/eleventy-plugin-syntaxhighlight/src/markdownSyntaxHighlightOptions.js")({
  lineSeparator: "\n",
});

const SHELL = new Set(["sh", "bash", "shell", "console", "zsh"]);
const SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;
const FIGURE = /^<!--\s*figure:\s*([\w-]+)\s*-->\s*$/;
const COMMENT = /^<!--(?:(?!-->)[\s\S])*-->$/;
const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING)\]$/i;
// The pixel icon beside a callout's title, by kind: a note or a tip asks to
// look (`eye`), a warning or an important point warns (`warning`).
const ICONS = { note: "eye", tip: "eye", important: "warning", warning: "warning" };
const TITLES = {
  en: { note: "Note", tip: "Tip", important: "Important", warning: "Warning" },
  fr: { note: "Note", tip: "Astuce", important: "Important", warning: "Attention" },
};

/**
 * markdown-it with Prism classes. `html` is on so comments (figures) parse;
 * any other raw HTML is rejected by the docs_no_raw_html rule.
 */
export function createDocsMarkdown() {
  return new MarkdownIt({
    html: true,
    // Languages Prism does not know fall back to markdown-it's escaping.
    highlight: (str, lang) =>
      lang && lang !== "text" && prismLoader(lang.split("/")[0]) ? prismHighlight(str, lang) : "",
  });
}

/** GitHub-style heading slug: lowercase, punctuation dropped, spaces to hyphens. */
export function slug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const where = (page) => `docs ${page.version} ${page.lang}/${page.path}`;

/** Where a repo-relative file the page points at is served. */
function resolveTarget(page, ctx, href) {
  const m = /^([^#?]*)(\?[^#]*)?(?:#(.*))?$/.exec(href);
  const [, file, query = "", hash] = m;
  const dir = posix.dirname(page.sourcePath);
  const target = posix.normalize(posix.join(dir, file));
  if (target.startsWith("..")) {
    throw new Error(`${where(page)}: link ${href} leaves the repository`);
  }
  const version = { id: page.version, latest: page.latest };
  const docsRoot = `docs/${page.lang}/`;
  if (target.startsWith(docsRoot) && target.endsWith(".md")) {
    const rel = target.slice(docsRoot.length, -".md".length);
    const path = rel === "index" ? "" : rel.replace(/\/index$/, "");
    if (!ctx.pageExists(page.version, page.lang, path)) {
      throw new Error(`${where(page)}: broken link ${href} (no page ${target})`);
    }
    return ctx.urlFor(version, page.lang, path, hash);
  }
  if (target.startsWith("docs/assets/")) {
    return `${ctx.assetBase}/${target.slice("docs/assets/".length)}${query}${hash ? `#${hash}` : ""}`;
  }
  return `https://github.com/${ctx.repo}/blob/v${page.release}/${target}${hash ? `#${hash}` : ""}`;
}

const isRelative = (href) => href && !SCHEME.test(href) && !/^[#/]/.test(href);

const installed = new WeakSet();

/** Adds the documentation rules to `md` (once); they read page and ctx from `env`. */
function install(md) {
  if (installed.has(md)) return;
  installed.add(md);

  // Raw HTML throws; a lone comment is kept (figures among them). Runs before
  // the rules below add their own HTML tokens.
  md.core.ruler.push("docs_no_raw_html", (state) => {
    const isComment = (t) => COMMENT.test(t.content.trim());
    for (const block of state.tokens) {
      const raw = block.type === "html_block" ? [block] : (block.children ?? []).filter((t) => t.type === "html_inline");
      if (raw.some((t) => !isComment(t))) {
        throw new Error(`${where(state.env.page)}: raw HTML is not allowed`);
      }
    }
  });

  // Heading ids, deduplicated like GitHub does (-1, -2). The heading's text
  // becomes a link to itself (a "#" shows on hover and focus, docs.css),
  // unless it already holds a link.
  md.core.ruler.push("docs_heading_ids", (state) => {
    const seen = new Map();
    const { tokens } = state;
    tokens.forEach((t, i) => {
      if (t.type !== "heading_open" || !/^h[2-4]$/.test(t.tag)) return;
      const inline = tokens[i + 1];
      const text = inline.children
        .filter((c) => c.type === "text" || c.type === "code_inline")
        .map((c) => c.content)
        .join("");
      const base = slug(text);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const id = n ? `${base}-${n}` : base;
      t.attrSet("id", id);
      if (inline.children.some((c) => c.type === "link_open")) return;
      const open = new state.Token("link_open", "a", 1);
      open.attrs = [["class", "heading-link"], ["href", `#${id}`]];
      inline.children.unshift(open);
      inline.children.push(new state.Token("link_close", "a", -1));
    });
  });

  // Links between pages, to files of the repository, to assets.
  md.core.ruler.push("docs_links", (state) => {
    const { page, ctx } = state.env;
    for (const block of state.tokens) {
      for (const t of block.children ?? []) {
        if (t.type !== "link_open") continue;
        const href = t.attrGet("href");
        if (isRelative(href)) t.attrSet("href", resolveTarget(page, ctx, href));
      }
    }
  });

  // > [!WARNING] becomes an <aside class="callout callout-warning">.
  md.core.ruler.push("docs_callouts", (state) => {
    const { tokens } = state;
    const titles = TITLES[state.env.page.lang] ?? TITLES.en;
    for (let i = 0; i < tokens.length; i++) {
      const open = tokens[i];
      if (open.type !== "blockquote_open") continue;
      const para = tokens[i + 1];
      const inline = tokens[i + 2];
      if (para?.type !== "paragraph_open" || inline?.type !== "inline") continue;
      const first = inline.children[0];
      const kind = first?.type === "text" && CALLOUT.exec(first.content.trim())?.[1].toLowerCase();
      if (!kind) continue;

      // Drop the marker and the line break after it.
      let drop = 1;
      if (inline.children[1]?.type === "softbreak") drop = 2;
      inline.children.splice(0, drop);
      inline.content = inline.content.replace(/^[^\n]*\n?/, "");
      const empty = inline.children.length === 0;

      let depth = 0;
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j].type === "blockquote_open") depth++;
        if (tokens[j].type === "blockquote_close" && depth-- === 0) {
          tokens[j].tag = "aside";
          break;
        }
      }
      open.tag = "aside";
      open.attrSet("class", `callout callout-${kind}`);
      const title = new state.Token("html_block", "", 0);
      title.content = `<p class="callout-title">${iconSvg(ICONS[kind], 12)}${md.utils.escapeHtml(titles[kind])}</p>\n`;
      tokens.splice(i + 1, empty ? 3 : 0, title);
    }
  });

  // An ordered list whose items all open with bold text is a list of steps.
  md.core.ruler.push("docs_steps", (state) => {
    const { tokens } = state;
    tokens.forEach((open, i) => {
      if (open.type !== "ordered_list_open") return;
      const items = [];
      for (let j = i + 1; tokens[j].level > open.level; j++) {
        if (tokens[j].type === "list_item_open" && tokens[j].level === open.level + 1) items.push(j);
      }
      const opensBold = (j) =>
        tokens[j + 1]?.type === "paragraph_open" &&
        // markdown-it leaves empty text tokens around emphasis.
        tokens[j + 2]?.children?.find((c) => c.type !== "text" || c.content)?.type === "strong_open";
      // role="list": Safari drops the list semantics of a list without
      // markers (list-style: none in docs.css).
      if (items.length && items.every(opensBold)) {
        open.attrJoin("class", "steps");
        open.attrSet("role", "list");
      }
    });
  });

  // Shell blocks get a header; the copy button is added by script.
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const html = fence(tokens, idx, options, env, self);
    const lang = tokens[idx].info.trim().split(/\s+/)[0].split("/")[0];
    return SHELL.has(lang)
      ? `<div class="code-block" data-copy><div class="code-head"><span>// shell</span></div>${html}</div>\n`
      : html;
  };

  // Tables scroll sideways inside a wrapper rather than widen the page.
  md.renderer.rules.table_open = (tokens, idx, options, env, self) =>
    `<div class="docs-table">${self.renderToken(tokens, idx, options)}`;
  md.renderer.rules.table_close = (tokens, idx, options, env, self) =>
    `${self.renderToken(tokens, idx, options)}</div>\n`;

  // <!-- figure: name --> on its own line.
  const htmlBlock = md.renderer.rules.html_block;
  md.renderer.rules.html_block = (tokens, idx, options, env, self) => {
    const name = FIGURE.exec(tokens[idx].content.trim())?.[1];
    if (!name) return htmlBlock(tokens, idx, options, env, self);
    const { page, ctx } = env;
    const html = ctx.figure(name, page.lang);
    if (html == null) throw new Error(`${where(page)}: unknown figure ${name}`);
    // Named after the figure's title. On a phone the figure's portrait
    // drawing shows instead of the wide one (docs.css), so it fits.
    return `<figure class="docs-figure" aria-labelledby="${name}-title">${html}</figure>\n`;
  };

  // A screenshot alone in its paragraph is an app screenshot: it becomes a
  // figure.shot, as articles write theirs, and the device frame is drawn
  // around its picture (chrome.css). The paragraph goes, since a figure
  // cannot sit inside one.
  md.core.ruler.push("docs_shots", (state) => {
    const { tokens } = state;
    for (let i = 0; i + 2 < tokens.length; i++) {
      if (tokens[i].type !== "paragraph_open" || tokens[i + 2].type !== "paragraph_close") continue;
      const parts = tokens[i + 1].children?.filter((c) => !(c.type === "text" && !c.content.trim())) ?? [];
      if (parts.length !== 1 || parts[0].type !== "image") continue;
      if (!darkTwin(state.env.page, state.env.ctx, parts[0].attrGet("src"))) continue;
      parts[0].meta = { ...parts[0].meta, shot: true };
      tokens[i].hidden = tokens[i + 2].hidden = true;
    }
  });

  // Screenshots: `-light` images with a `-dark` twin become a <picture>.
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const { page, ctx } = env;
    const t = tokens[idx];
    const src = t.attrGet("src");
    const alt = md.utils.escapeHtml(self.renderInlineAsText(t.children, options, env));
    // Width and height from the file, so the page does not move as it loads.
    const attrs = (url, size) =>
      `src="${md.utils.escapeHtml(url)}" alt="${alt}"${size ? ` width="${size.width}" height="${size.height}"` : ""} loading="lazy" decoding="async"`;
    if (!isRelative(src)) return `<img ${attrs(src)}>`;

    const target = assetTarget(page, src);
    const img = `<img ${attrs(assetUrl(ctx, target), ctx.imageSize?.(page.version, target))}>`;
    const dark = darkTwin(page, ctx, src);
    if (!dark) return img;
    // Without JS the page and this source both follow the system theme
    // (tokens.css); with it, docs.js points the source at the site's theme.
    const picture = `<picture><source data-theme-dark srcset="${md.utils.escapeHtml(assetUrl(ctx, dark))}" media="(prefers-color-scheme: dark)">${img}</picture>`;
    return t.meta?.shot ? `<figure class="shot">${picture}</figure>` : picture;
  };
}

/** The repository path of a relative image; it must be under docs/assets. */
function assetTarget(page, src) {
  const target = posix.normalize(posix.join(posix.dirname(page.sourcePath), src));
  if (!target.startsWith("docs/assets/")) {
    throw new Error(`${where(page)}: image ${src} is not in docs/assets`);
  }
  return target;
}

const assetUrl = (ctx, file) => `${ctx.assetBase}/${file.slice("docs/assets/".length)}`;

/** The `-dark` twin of a relative `-light` image, if the release has one. */
function darkTwin(page, ctx, src) {
  if (!isRelative(src)) return null;
  const target = assetTarget(page, src);
  const dark = target.replace(/-light(\.[^./]+)$/, "-dark$1");
  return dark !== target && ctx.fileExists(page.version, dark) ? dark : null;
}

/**
 * @param page a DocPage (lib/docs.js)
 * @param ctx { md, figure(name, lang) -> html|null, pageExists(version, lang, path),
 *   fileExists(version, repoPath), imageSize?(version, repoPath) -> { width, height }|null,
 *   repo, assetBase, urlFor(version, lang, path, hash) }
 */
export function renderDocBody(page, ctx) {
  install(ctx.md);
  return ctx.md.render(page.body, { page, ctx });
}

/**
 * The h2 headings of a rendered body, for "On this page": `{ id, text }`,
 * `text` still HTML-escaped with its inline tags removed.
 */
export function pageHeadings(html) {
  return [...html.matchAll(/<h2 id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(([, id, inner]) => ({
    id,
    text: inner.replace(/<[^>]*>/g, "").trim(),
  }));
}
