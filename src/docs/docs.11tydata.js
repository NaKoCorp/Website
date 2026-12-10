// Data shared by the documentation pages (page.njk) and homes (home.njk).
// Each is paginated over an entry of lib/docs.js (`renders` or `homes`)
// that carries its URLs; this maps the entry to what the layouts read.

import { labels } from "../../lib/i18n.js";

const entry = (data) => data.doc ?? data.home;
const docsTitle = (item) =>
  item.latest
    ? labels[item.lang].docsTitle
    : labels[item.lang].docsTitleVersion.replace("{version}", item.version);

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
    // An older release names itself in the title ("Docker · Barking 0.11
    // documentation"), so its tabs and results differ from the latest's.
    siteTitle: (data) => (data.doc ? docsTitle(data.doc) : "NakoCorp"),
    title: (data) => (data.doc ? data.doc.title : docsTitle(data.home)),
    description: (data) => (data.doc ? data.doc.description : labels[data.home.lang].docsLead),
  },
};
