// Page data of the homepage (home.njk): one page per language, on the shared
// layout, with the homepage's own stylesheet and script.
const homeUrl = (lang) => (lang === "en" ? "/" : `/${lang}/`);

export default {
  permalink: (data) => homeUrl(data.lang),
  layout: "layouts/base.njk",
  eleventyExcludeFromCollections: true,
  siteTitle: "NakoCorp",
  styles: ["/assets/css/site.css"],
  scripts: ["/assets/js/site.js"],
  eleventyComputed: {
    title: (data) => data.home[data.lang].meta_title,
    description: (data) => data.home[data.lang].description,
    // The other language's homepage: the EN / FR switch and hreflang.
    altUrl: (data) => homeUrl(data.lang === "en" ? "fr" : "en"),
    alternates: () => [
      { lang: "en", url: homeUrl("en") },
      { lang: "fr", url: homeUrl("fr") },
    ],
  },
};
