// The hourly watch of NakoCorp's Barking fleet (scripts/watch-fleet.js): every
// gate copy behind gate.barking.nakocorp.com serves the same day keys, today's
// and tomorrow's included, and every push relay copy behind
// push.barking.nakocorp.com answers. Dependencies are injected so the tests
// run without network.

export const GATE_NAME = "gate.barking.nakocorp.com";
export const PUSH_NAME = "push.barking.nakocorp.com";
export const GATE_PORT = 4435;
export const RELAY_PORT = 4434;

const DAY_MS = 86_400_000;

/** "addr:port", with an IPv6 address in brackets. */
export const hostPort = (addr, port) => (addr.includes(":") ? `[${addr}]:${port}` : `${addr}:${port}`);

/** Canonical form of a key list, to compare copies. */
const canon = (keys) => JSON.stringify([...keys].sort((a, b) => a.day - b.day).map(({ day, n }) => [day, n]));

/**
 * @param {object} deps
 * @param {(name: string) => Promise<string[]>} deps.resolve  A and AAAA addresses of a name.
 * @param {(target: string, id: string) => Promise<{status: "keys"|"refused"|"wrongid"|"timeout", keys?: {day:number,n:string}[]}>} deps.gateKeys
 *   `barking gate-keys target id`: "timeout" only for "does not respond in time";
 *   "wrongid" when the pinned handshake fails (another identity answers);
 *   "refused" when the copy has the identity but serves no day keys (a relay).
 * @param {string} deps.gateId   The gate identifier, from the bulletin online.
 * @param {string} deps.relayId  The relay identifier (repository variable BARKING_RELAY_ID).
 * @param {Date} deps.now
 * @param {boolean} [deps.ipv6=true]  False on a runner without IPv6 (GitHub's): AAAA addresses are skipped.
 * @returns {Promise<{ok: boolean, problems: string[]}>}
 */
export async function watchFleet({ resolve, gateKeys, gateId, relayId, now, ipv6 = true }) {
  const problems = [];
  const reachable = (addrs) => (ipv6 ? addrs : addrs.filter((a) => !a.includes(":")));
  const tomorrow = Math.floor(now.getTime() / DAY_MS) + 1;

  const gates = reachable(await resolve(GATE_NAME).catch(() => []));
  if (!gates.length) problems.push(`${GATE_NAME} has no address`);
  if (!gateId) problems.push("no gate identifier in the bulletin online");
  let ref = null;
  for (const addr of gateId ? gates : []) {
    const target = hostPort(addr, GATE_PORT);
    const r = await gateKeys(target, gateId);
    if (r.status === "timeout") {
      problems.push(`gate ${target} does not answer`);
      continue;
    }
    if (r.status !== "keys") {
      problems.push(`gate ${target} refuses to give its day keys`);
      continue;
    }
    if (!r.keys.some((k) => k.day === tomorrow)) problems.push(`gate ${target} has no key for tomorrow (day ${tomorrow})`);
    const c = canon(r.keys);
    if (ref === null) ref = { target, c };
    else if (c !== ref.c) problems.push(`gate ${target} serves other day keys than ${ref.target}`);
  }

  const relays = reachable(await resolve(PUSH_NAME).catch(() => []));
  if (!relays.length) problems.push(`${PUSH_NAME} has no address`);
  if (!relayId) problems.push("the repository variable BARKING_RELAY_ID is not set (scripts/fleet.sh apply sets it)");
  for (const addr of relayId ? relays : []) {
    const target = hostPort(addr, RELAY_PORT);
    const r = await gateKeys(target, relayId);
    if (r.status === "timeout") problems.push(`relay ${target} does not answer`);
    else if (r.status === "wrongid") problems.push(`relay ${target} answers with another identity`);
  }

  return { ok: problems.length === 0, problems };
}
