// The public ledger (finances/ledger.csv): parsing, checks and totals for the
// transparency page. Amounts are kept in cents so totals add up exactly.

const COLUMNS = ["date", "type", "vendor", "category", "description_en", "description_fr", "invoice", "net_eur", "vat_eur", "total_eur", "original", "receipt"];

const cents = (value, line) => {
  if (!/^-?\d+\.\d{2}$/.test(value)) throw new Error(`ledger line ${line}: "${value}" is not an amount like 12.34`);
  return Math.round(Number(value) * 100);
};

// One entry per line. Fields never contain a comma, so a plain split is exact;
// a line with the wrong number of fields fails the build instead of shifting.
export function parseLedger(text) {
  const lines = String(text).trim().split(/\r?\n/);
  const header = lines.shift().split(",");
  if (header.join(",") !== COLUMNS.join(",")) throw new Error(`ledger header must be: ${COLUMNS.join(",")}`);
  return lines.filter((l) => l.trim()).map((raw, i) => {
    const n = i + 2;
    const fields = raw.split(",");
    if (fields.length !== COLUMNS.length) throw new Error(`ledger line ${n}: ${fields.length} fields, expected ${COLUMNS.length}`);
    const row = Object.fromEntries(COLUMNS.map((c, j) => [c, fields[j].trim()]));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error(`ledger line ${n}: bad date "${row.date}"`);
    if (!["expense", "income"].includes(row.type)) throw new Error(`ledger line ${n}: type must be expense or income`);
    const entry = {
      ...row,
      month: row.date.slice(0, 7),
      net: cents(row.net_eur, n),
      vat: cents(row.vat_eur, n),
      total: cents(row.total_eur, n),
    };
    if (entry.net + entry.vat !== entry.total) throw new Error(`ledger line ${n}: net + VAT is not the total`);
    return entry;
  });
}

const sum = (entries) => entries.reduce((s, e) => s + e.total, 0);

// Totals per month (newest first) and per category, spent and received.
// Each month also splits its spending by category, in the overall category
// order, for the chart on the transparency page; `largest` is the biggest
// month's spending, the chart's full width.
export function summarize(entries) {
  const months = [...new Set(entries.map((e) => e.month))].sort().reverse();
  const expenses = entries.filter((e) => e.type === "expense");
  const income = entries.filter((e) => e.type === "income");
  const categories = [...new Set(expenses.map((e) => e.category))]
    .map((category) => ({ category, spent: sum(expenses.filter((e) => e.category === category)) }))
    .sort((a, b) => b.spent - a.spent);
  const perMonth = months.map((month) => {
    const inMonth = entries.filter((e) => e.month === month);
    const spending = inMonth.filter((e) => e.type === "expense");
    const spent = sum(spending);
    const received = sum(inMonth.filter((e) => e.type === "income"));
    const byCategory = categories
      .map(({ category }) => ({ category, spent: sum(spending.filter((e) => e.category === category)) }))
      .filter((c) => c.spent > 0);
    return { month, spent, received, byCategory, entries: inMonth };
  });
  return {
    spent: sum(expenses),
    received: sum(income),
    invoices: entries.filter((e) => e.receipt).length,
    largest: Math.max(0, ...perMonth.map((m) => m.spent)),
    months: perMonth,
    categories,
  };
}

// 4129 cents -> "€41.29" (en) or "41,29 €" (fr).
export function formatEuros(cents, lang) {
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { style: "currency", currency: "EUR" }).format(cents / 100);
}

// "2026-11" -> "November 2026" / "novembre 2026".
export function formatMonth(month, lang) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

// The original amount of a payment in another currency, "25.00 USD", in the
// page language: "US$25.00" / "25,00 $US".
export function formatOriginal(original, lang) {
  const m = /^(\d+\.\d{2}) ([A-Z]{3})$/.exec(String(original).trim());
  if (!m) return original;
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", { style: "currency", currency: m[2] }).format(Number(m[1]));
}

// A whole number of US dollars as the sponsor page writes it: "$50" (en),
// "50 $" (fr, with a no-break space).
export function formatDollars(usd, lang) {
  const n = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 0 }).format(usd);
  return lang === "fr" ? `${n} $` : `$${n}`;
}
