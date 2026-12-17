import { test } from "node:test";
import assert from "node:assert/strict";
import { watchFleet } from "../lib/watch-fleet.js";

// 2026-12-16 is day 20803 since the epoch.
const now = new Date("2026-12-16T10:00:00Z");
const today = 20803;
const keys = [today, today + 1].map((day) => ({ day, n: `N${day}` }));
const dns = {
  "gate.barking.nakocorp.com": ["192.0.2.10", "192.0.2.11", "2001:db8::11"],
  "push.barking.nakocorp.com": ["192.0.2.10", "192.0.2.12"],
};

/** A fake `barking gate-keys`: `answers` maps "addr:port" to a result. */
function fleet(answers = {}) {
  const asked = [];
  return {
    asked,
    resolve: async (name) => dns[name] ?? [],
    gateKeys: async (target, id) => {
      asked.push([target, id]);
      if (target in answers) return answers[target];
      if (target.endsWith(":4435")) return { status: "keys", keys };
      return { status: "refused" };
    },
    gateId: "GATEID",
    relayId: "RELAYID",
    now,
  };
}

test("all copies agree", async () => {
  const f = fleet();
  const r = await watchFleet(f);
  assert.deepEqual(r, { ok: true, problems: [] });
  assert.ok(f.asked.some(([t, id]) => t === "[2001:db8::11]:4435" && id === "GATEID"));
  assert.ok(f.asked.some(([t, id]) => t === "192.0.2.12:4434" && id === "RELAYID"));
});

test("a copy serves other keys", async () => {
  const other = [{ day: today, n: "X" }, { day: today + 1, n: `N${today + 1}` }];
  const r = await watchFleet(fleet({ "192.0.2.11:4435": { status: "keys", keys: other } }));
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /192\.0\.2\.11:4435/);
});

test("a copy lacks tomorrow", async () => {
  const r = await watchFleet(fleet({ "192.0.2.10:4435": { status: "keys", keys: [keys[0]] } }));
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /192\.0\.2\.10:4435/.test(p) && /tomorrow/.test(p)));
});

test("a gate address does not answer", async () => {
  const r = await watchFleet(fleet({ "192.0.2.11:4435": { status: "timeout" } }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ["gate 192.0.2.11:4435 does not answer"]);
});

test("a relay address does not answer", async () => {
  const r = await watchFleet(fleet({ "192.0.2.12:4434": { status: "timeout" } }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ["relay 192.0.2.12:4434 does not answer"]);
});

test("a name without any address", async () => {
  const f = fleet();
  f.resolve = async (name) => (name.startsWith("push.") ? [] : dns[name]);
  const r = await watchFleet(f);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /push\.barking\.nakocorp\.com/.test(p)));
});

test("a missing relay id is a problem, not a probe with a made-up id", async () => {
  const f = fleet();
  f.relayId = "";
  const r = await watchFleet(f);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /BARKING_RELAY_ID/.test(p)));
  assert.ok(!f.asked.some(([t]) => t.endsWith(":4434")));
});

test("IPv6 addresses are skipped on a runner without IPv6", async () => {
  const f = fleet({ "[2001:db8::11]:4435": { status: "timeout" } });
  f.ipv6 = false;
  const r = await watchFleet(f);
  assert.deepEqual(r, { ok: true, problems: [] });
  assert.ok(!f.asked.some(([t]) => t.startsWith("[")));
});

test("a relay copy with another identity", async () => {
  const r = await watchFleet(fleet({ "192.0.2.12:4434": { status: "wrongid" } }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ["relay 192.0.2.12:4434 answers with another identity"]);
});
