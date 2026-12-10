// The public ledger (finances/ledger.csv, see lib/finances.js) for the
// transparency page. A malformed ledger fails the build. FINANCES_LEDGER
// overrides the path (tests use a fixture).

import { readFileSync } from "node:fs";
import { parseLedger, summarize } from "../../lib/finances.js";

export default function () {
  const entries = parseLedger(readFileSync(process.env.FINANCES_LEDGER || "finances/ledger.csv", "utf8"));
  return { entries, ...summarize(entries) };
}
