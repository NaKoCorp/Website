import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { formatEuros, formatMonth, formatOriginal, parseLedger, summarize } from "../lib/finances.js";
import { buildSite } from "./helpers/build.js";

const HEADER = "date,type,vendor,category,description_en,description_fr,invoice,net_eur,vat_eur,total_eur,original,receipt";
const line = (over = {}) => {
  const row = { date: "2026-11-24", type: "expense", vendor: "OVHcloud", category: "infrastructure", description_en: "Relay", description_fr: "Relais",
    invoice: "FR1", net_eur: "4.49", vat_eur: "0.90", total_eur: "5.39", original: "", receipt: "2026-11/a.pdf", ...over };
  return Object.values(row).join(",");
};

test("the ledger parses amounts in cents and checks that each line adds up", () => {
  const [e] = parseLedger(`${HEADER}\n${line()}`);
  assert.equal(e.total, 539);
  assert.equal(e.month, "2026-11");
  assert.throws(() => parseLedger(`${HEADER}\n${line({ total_eur: "5.40" })}`), /net \+ VAT/);
  assert.throws(() => parseLedger(`${HEADER}\n${line({ net_eur: "4,49" })}`), /fields|amount/);
  assert.throws(() => parseLedger(`${HEADER}\n${line({ type: "gift" })}`), /type/);
  assert.throws(() => parseLedger(`date,amount\n2026-11-24,5.39`), /header/);
});

test("totals per month and per category add up to the overall totals", () => {
  const entries = parseLedger([HEADER, line(), line({ date: "2026-12-01", category: "app-stores", net_eur: "82.50", vat_eur: "16.50", total_eur: "99.00" }),
    line({ type: "income", category: "sponsorships", net_eur: "6.00", vat_eur: "0.00", total_eur: "6.00" })].join("\n"));
  const s = summarize(entries);
  assert.equal(s.spent, 539 + 9900);
  assert.equal(s.received, 600);
  assert.deepEqual(s.months.map((m) => m.month), ["2026-12", "2026-11"]);
  assert.equal(s.months.reduce((n, m) => n + m.spent, 0), s.spent);
  assert.equal(s.categories[0].category, "app-stores");
  // Each month splits its spending by category; the chart scales on the largest.
  for (const m of s.months) assert.equal(m.byCategory.reduce((n, c) => n + c.spent, 0), m.spent);
  assert.deepEqual(s.months[0].byCategory, [{ category: "app-stores", spent: 9900 }]);
  assert.equal(s.largest, 9900);
  assert.equal(s.invoices, 3);
});

test("amounts and months are formatted per language", () => {
  assert.equal(formatEuros(4145, "en"), "€41.45");
  assert.match(formatEuros(4145, "fr"), /^41,45\s€$/);
  assert.equal(formatMonth("2026-11", "en"), "November 2026");
  assert.equal(formatMonth("2026-12", "fr"), "décembre 2026");
  assert.equal(formatOriginal("25.00 USD", "en"), "US$25.00");
  assert.match(formatOriginal("25.00 USD", "fr"), /^25,00\s\$US$/);
});

test("the real ledger is valid and every line points to an existing receipt", async () => {
  const entries = parseLedger(await readFile("finances/ledger.csv", "utf8"));
  assert.ok(entries.length > 0);
  for (const e of entries) {
    if (e.type === "expense") assert.ok(e.receipt, `${e.invoice} has no receipt`);
    if (e.receipt) assert.ok(existsSync(join("finances/receipts", e.receipt)), e.receipt);
    if (e.receipt) assert.ok(e.receipt.startsWith(`${e.month}/${e.date}-`), `${e.receipt} is not filed under its date`);
  }
  const dates = entries.map((e) => e.date);
  assert.deepEqual(dates, [...dates].sort(), "ledger lines are in date order");
});

test("every published receipt is listed in the ledger", async () => {
  const listed = new Set(parseLedger(await readFile("finances/ledger.csv", "utf8")).map((e) => e.receipt));
  for (const month of await readdir("finances/receipts")) {
    for (const file of await readdir(join("finances/receipts", month))) {
      if (file.endsWith(".pdf")) assert.ok(listed.has(`${month}/${file}`), `${month}/${file} is not in the ledger`);
    }
  }
});

// Receipts are flattened images: no text layer that could still hold the
// buyer's name or address (finances/README.md).
test("no receipt carries a text layer or the buyer's details", async () => {
  for (const month of await readdir("finances/receipts")) {
    for (const file of await readdir(join("finances/receipts", month))) {
      const pdf = await readFile(join("finances/receipts", month, file), "latin1");
      assert.ok(!/\/Font\b/.test(pdf), `${file} still has fonts, so text`);
      assert.ok(!/\/EmbeddedFile|\/Metadata\b/.test(pdf), `${file} has attachments or metadata`);
      assert.ok(!/gueriot|cr[eé]teil|94100/i.test(pdf), `${file} names the buyer`);
    }
  }
});

let out;
const site = async () => (out ??= await buildSite());

for (const [lang, url, alt] of [["en", "/en/transparency/", "/fr/transparence/"], ["fr", "/fr/transparence/", "/en/transparency/"]]) {
  test(`${url} shows the totals, links each invoice and its translation`, async () => {
    const html = await readFile(join(await site(), url, "index.html"), "utf8");
    assert.match(html, new RegExp(`<html lang="${lang}"`));
    assert.ok(html.includes(`href="${alt}"`));
    assert.ok(html.includes(lang === "en" ? "€182.10" : "182,10"));
    assert.ok(html.includes('href="/finances/receipts/2026-11/2026-11-24-ovh-FR82176232.pdf"'));
    const footer = /<footer[\s\S]*<\/footer>/.exec(html)[0];
    assert.ok(footer.includes(`href="${url}"`));
  });
}

test("the receipts are copied to the site", async () => {
  assert.ok(existsSync(join(await site(), "finances/receipts/2026-12/2026-12-10-ovh-FR82865232.pdf")));
});
