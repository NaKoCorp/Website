import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import { siteManifest } from "../lib/deploy-check.js";

// The Barking app's universal links: iOS reads
// /.well-known/apple-app-site-association on www.nakocorp.com, and opens the
// app for /card/ and /node/. Without the app, those pages load instead.
let out;
const site = async () => (out ??= await buildSite());

test("apple-app-site-association names the Barking app and its two paths", async () => {
  const raw = await readFile(join(await site(), ".well-known/apple-app-site-association"), "utf8");
  const aasa = JSON.parse(raw);
  assert.deepEqual(aasa.applinks.details.map((d) => d.appIDs), [["UFKR92LK76.com.nakocorp.barking"]]);
  assert.deepEqual(
    aasa.applinks.details[0].components.map((c) => c["/"]),
    ["/card/", "/node/"],
  );
});

test("the deploy check covers apple-app-site-association", async () => {
  const paths = siteManifest(await site()).map((f) => f.path);
  assert.ok(paths.includes(".well-known/apple-app-site-association"), "not in the manifest");
});

for (const kind of ["card", "node"]) {
  test(`/${kind}/ hands its fragment to barking://${kind}, in both languages, unindexed`, async () => {
    const html = await readFile(join(await site(), kind, "index.html"), "utf8");
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.equal(html.match(new RegExp(`href="barking://${kind}" data-app-link`, "g"))?.length, 2);
    assert.ok(html.includes(`"barking://${kind}" + hash`), "the script does not copy the fragment");
    assert.match(html, /<section lang="en"/);
    assert.match(html, /<section lang="fr"/);
    // No third-party script: the fragment never leaves the page.
    assert.doesNotMatch(html, /<script[^>]+src=/);
  });
}

test("the app-link pages stay out of the sitemap", async () => {
  const sitemap = await readFile(join(await site(), "sitemap.xml"), "utf8");
  assert.doesNotMatch(sitemap, /\/(card|node)\//);
});

// The app usually opens before these pages finish loading: no live scene,
// no script file. Blanche is a single picture (Paper, or Ink for a dark
// theme) above the two language sections, each with its lead and its link
// into the app.
const LEADS = {
  card: { en: "Someone shared their Barking contact card with you.", fr: "Quelqu’un vous a partagé sa carte de contact Barking." },
  node: { en: "Someone shared a Barking relay with you.", fr: "Quelqu’un vous a partagé un relais Barking." },
};
const ACTION = { en: "Open in Barking", fr: "Ouvrir dans Barking" };

test("/card/ and /node/ load no script file; one picture of Blanche sits above each language's lead and its Open in Barking link", async () => {
  for (const kind of ["card", "node"]) {
    const html = await readFile(join(await site(), kind, "index.html"), "utf8");
    assert.doesNotMatch(html, /<script[^>]+src=/, `${kind}: a script file`);
    assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"/, `${kind}: a stylesheet file`);
    assert.doesNotMatch(html, /data-sky|class="sky/, `${kind}: a scene`);
    assert.equal((html.match(/<img\b/g) ?? []).length, 1, `${kind}: one image`);
    assert.match(
      html,
      /<picture class="mascot"><source srcset="\/assets\/design\/mascot\/attentive-ink\.svg" media="\(prefers-color-scheme: dark\)" data-theme-dark(="")?><img src="\/assets\/design\/mascot\/attentive-paper\.svg" alt="" width="64" height="58"><\/picture>/,
      `${kind}: Blanche`,
    );
    for (const lang of ["en", "fr"]) {
      const section = new RegExp(`<section lang="${lang}" data-lang="${lang}">([\\s\\S]*?)</section>`).exec(html)[1];
      assert.ok(section.includes(LEADS[kind][lang]), `${kind} (${lang}): its lead`);
      assert.match(section, new RegExp(`data-app-link(="")?>${ACTION[lang]}</a>`), `${kind} (${lang}): its link into the app`);
      assert.doesNotMatch(section, /<img\b/, `${kind} (${lang}): Blanche is shared by both languages`);
    }
  }
});
