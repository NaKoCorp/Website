// Directory data shared by src/<lang>/blog/. BLOG_DRAFTS is read when the data
// is evaluated (not at import time) so consecutive builds in one process each
// see their own value.
const showDrafts = () => process.env.BLOG_DRAFTS === "1";

export function blogData(lang) {
  return {
    lang,
    layout: "layouts/article.njk",
    permalink(data) {
      if (data.draft && !showDrafts()) return false;
      return `/${lang}/blog/${data.page.fileSlug}/`;
    },
    eleventyComputed: {
      // The Atom feed plugin reads `summary`.
      summary: (data) => data.description,
      eleventyExcludeFromCollections: (data) => Boolean(data.draft) && !showDrafts(),
    },
  };
}

// Blocks of an article body that scroll sideways (code blocks, diagram
// figures, tables) take the keyboard focus, so a keyboard can scroll them
// (WCAG 2.1.1). A <pre> becomes a named region; a table keeps its own role
// in a named, focusable wrapper; a figure keeps its role (named by its
// caption) and only becomes focusable. Code inside a block is escaped by
// then, so only real tags match.
const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const textOf = (html) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

export function scrollRegions(html, labels) {
  return String(html ?? "")
    .replace(/<pre(?=[\s>])([^>]*)>/g, (tag, attrs) =>
      /\btabindex=/.test(attrs)
        ? tag
        : `<pre${attrs} tabindex="0" role="region" aria-label="${escapeAttr(labels.codeRegion)}">`,
    )
    .replace(/<table(?=[\s>])[\s\S]*?<\/table>/g, (table) => {
      const caption = table.match(/<caption[^>]*>([\s\S]*?)<\/caption>/);
      const name = caption ? textOf(caption[1]) || labels.tableRegion : labels.tableRegion;
      return `<div class="table-scroll" tabindex="0" role="region" aria-label="${escapeAttr(name)}">${table}</div>`;
    })
    .replace(/<figure(?=[\s>])([^>]*)>(?=\s*<svg[^>]*\bclass="(?:[^"]*\s)?diagram[\s"])/g, (tag, attrs) =>
      /\btabindex=/.test(attrs) ? tag : `<figure${attrs} tabindex="0">`,
    );
}
