// Data shared by the documentation pages (page.njk) and homes (home.njk).
// Each is paginated over an entry of lib/docs.js (`renders` or `homes`)
// that carries its URLs; this maps the entry to what the layouts read.

import { labels } from "../../lib/i18n.js";

const entry = (data) => data.doc ?? data.home;

export default {
  layout: "layouts/docs.njk",
  eleventyExcludeFromCollections: true,
  styles: ["/assets/docs/docs.css"],
  scripts: ["/assets/docs/docs.js"],
  // The skip link (layouts/base.njk) jumps past the site nav and docs bar.
  skipTo: "docs-content",
  eleventyComputed: {
    lang: (data) => entry(data).lang,
    canonicalUrl: (data) => entry(data).canonicalUrl,
    robots: (data) => entry(data).robots,
    alternates: (data) => entry(data).alternates,
    twinUrl: (data) => entry(data).twinUrl,
    siteTitle: (data) => (data.doc ? labels[data.doc.lang].docsTitle : "NakoCorp"),
    title: (data) => (data.doc ? data.doc.title : labels[data.home.lang].docsTitle),
    description: (data) => (data.doc ? data.doc.description : labels[data.home.lang].docsLead),
  },
};
