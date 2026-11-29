import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withSite } from "./helpers/site.js";

const post = (title, extra = "") =>
  `---\ntitle: ${title}\ndescription: d\ndate: 2026-11-19\n${extra}translationKey: upd\ntags: []\nbarking: false\n---\nBody\n`;

test("an edited article shows its last update date on the page, in the list and in the meta", async () => {
  const files = {
    "en/blog/upd.md": post("Edited", "updated: 2026-12-03\n"),
    "fr/blog/maj.md": post("Modifié", "updated: 2026-12-03\n"),
  };
  await withSite(files, async (out) => {
    const read = (p) => readFile(join(out, p), "utf8");
    const en = await read("en/blog/upd/index.html");
    const fr = await read("fr/blog/maj/index.html");
    assert.match(en, /Updated <time datetime="2026-12-03">December 3, 2026<\/time>/);
    assert.match(fr, /Mis à jour le <time datetime="2026-12-03">3 décembre 2026<\/time>/);
    assert.match(en, /<meta property="article:published_time" content="2026-11-19T00:00:00.000Z">/);
    assert.match(en, /<meta property="article:modified_time" content="2026-12-03T00:00:00.000Z">/);
    assert.match(await read("en/blog/index.html"), /Updated <time datetime="2026-12-03">/);
  });
});

test("an article never edited shows no update line", async () => {
  const files = { "en/blog/upd.md": post("Once"), "fr/blog/maj.md": post("Une fois") };
  await withSite(files, async (out) => {
    const en = await readFile(join(out, "en/blog/upd/index.html"), "utf8");
    assert.doesNotMatch(en, /Updated/);
    assert.doesNotMatch(en, /article:modified_time/);
  });
});

test("an update date before the publication date fails the build", async () => {
  const files = {
    "en/blog/upd.md": post("Wrong", "updated: 2026-11-01\n"),
    "fr/blog/maj.md": post("Faux"),
  };
  await assert.rejects(withSite(files, async () => {}), (err) => {
    let e = err;
    while (e) {
      if (/updated .* before .*date/i.test(e.message) && e.message.includes("upd.md")) return true;
      e = e.originalError || e.cause;
    }
    return false;
  });
});

const timed = (title, key, date) =>
  `---\ntitle: ${title}\ndescription: d\ndate: ${date}\ntranslationKey: ${key}\ntags: []\nbarking: false\n---\nBody\n`;

test("two articles of the same day keep the order of their times, and no time is shown", async () => {
  const files = {
    "en/blog/morning.md": timed("Morning post", "morning", "2027-01-05T09:15:00+01:00"),
    "en/blog/evening.md": timed("Evening post", "evening", "2027-01-05T18:40:00+01:00"),
    "fr/blog/matin.md": timed("Billet du matin", "morning", "2027-01-05T09:15:00+01:00"),
    "fr/blog/soir.md": timed("Billet du soir", "evening", "2027-01-05T18:40:00+01:00"),
  };
  await withSite(files, async (out) => {
    const read = (p) => readFile(join(out, p), "utf8");
    const index = await read("en/blog/index.html");
    // The evening post is the latest: it leads, and comes before the morning one.
    assert.match(index, /<a class="feature-card" href="\/en\/blog\/evening\/"/);
    assert.ok(index.indexOf('href="/en/blog/evening/"') < index.indexOf('href="/en/blog/morning/"'));
    // The list rows carry the full timestamp for index.js to sort on.
    assert.match(index, /data-date="2027-01-05T17:40:00.000Z"/);
    // The page shows the day only.
    const page = await read("en/blog/evening/index.html");
    assert.match(page, /<time datetime="2027-01-05">January 5, 2027<\/time>/);
    assert.doesNotMatch(page.replace(/<head>[\s\S]*<\/head>/, ""), />[^<]*(18:40|17:40)[^<]*</);
    // The newer one comes first in the feed too.
    const feed = await read("en/feed.xml");
    assert.ok(feed.indexOf("/en/blog/evening/") < feed.indexOf("/en/blog/morning/"));
  });
});

test("an article published just after midnight in Paris shows the Paris day", async () => {
  const files = {
    "en/blog/late.md": timed("Late", "late", "2027-01-06T00:20:00+01:00"),
    "fr/blog/tard.md": timed("Tard", "late", "2027-01-06T00:20:00+01:00"),
  };
  await withSite(files, async (out) => {
    const fr = await readFile(join(out, "fr/blog/tard/index.html"), "utf8");
    assert.match(fr, /<time datetime="2027-01-06">6 janvier 2027<\/time>/);
  });
});

test("an update on the publication day, without a time, does not fail the build", async () => {
  const files = {
    "en/blog/upd.md": timed("Same day", "upd", "2026-11-19T21:00:00+01:00").replace("translationKey", "updated: 2026-11-19\ntranslationKey"),
    "fr/blog/maj.md": timed("Même jour", "upd", "2026-11-19T21:00:00+01:00"),
  };
  await withSite(files, async (out) => {
    const en = await readFile(join(out, "en/blog/upd/index.html"), "utf8");
    assert.match(en, /Updated <time datetime="2026-11-19">/);
  });
});
