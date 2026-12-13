import { test } from "node:test";
import assert from "node:assert/strict";
import { assertLatestReleased, pickReleases } from "../lib/docs-versions.js";

const TAGS = [
  "v0.10.0",
  "v0.11.0",
  "v0.11.2",
  "v0.11.1",
  "v0.12.0-rc.1",
  "v0.9.0",
  "v0.11.2^{}",
].map((t) => `refs/tags/${t}`);

test("keeps the highest patch per minor within the range, newest first", () => {
  assert.deepEqual(pickReleases(TAGS, "0.10.0", "0.11.2"), [
    { id: "0.11", release: "0.11.2" },
    { id: "0.10", release: "0.10.0" },
  ]);
});

test("accepts bare tags and ignores peeled refs", () => {
  assert.deepEqual(pickReleases(["v0.11.2", "v0.11.2^{}"], "0.11.0", "0.11.2"), [
    { id: "0.11", release: "0.11.2" },
  ]);
});

test("latest caps the range", () => {
  assert.deepEqual(pickReleases(TAGS, "0.10.0", "0.11.1"), [
    { id: "0.11", release: "0.11.1" },
    { id: "0.10", release: "0.10.0" },
  ]);
});

test("without latest, follows every release from the floor up", () => {
  assert.deepEqual(pickReleases([...TAGS, "refs/tags/v0.13.1", "refs/tags/v0.13.0"], "0.11.0"), [
    { id: "0.13", release: "0.13.1" },
    { id: "0.11", release: "0.11.2" },
  ]);
  assert.deepEqual(pickReleases(TAGS, "0.11.0", null).map((r) => r.release), ["0.11.2"]);
});

test("ignores pre-releases and non-semver tags", () => {
  assert.deepEqual(pickReleases(["v0.12.0-rc.1", "nightly", "v1.0"], "0.1.0", "9.0.0"), []);
});

test("floor above latest gives nothing", () => {
  assert.deepEqual(pickReleases(TAGS, "0.12.0", "0.11.2"), []);
});

test("compares numerically, not as strings", () => {
  assert.deepEqual(pickReleases(["v0.9.0", "v0.10.0"], "0.9.0", "0.10.0").map((r) => r.id), [
    "0.10",
    "0.9",
  ]);
});

test("the pinned latest release must be tagged", () => {
  assert.doesNotThrow(() => assertLatestReleased(TAGS, "0.11.2"));
  assert.doesNotThrow(() => assertLatestReleased(["v0.11.0"], "0.11.0"));
  assert.throws(
    () => assertLatestReleased(TAGS, "0.11.3"),
    /Barking v0\.11\.3 is not released yet; merge the site after the release/,
  );
  assert.throws(() => assertLatestReleased([], "0.11.0"), /v0\.11\.0 is not released yet/);
});

test("a pre-release or a peeled ref alone does not count as the release", () => {
  assert.throws(() => assertLatestReleased(["refs/tags/v0.12.0-rc.1"], "0.12.0"));
  assert.throws(() => assertLatestReleased(["refs/tags/v0.12.0^{}"], "0.12.0"));
});
