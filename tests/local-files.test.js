// Local working files (private documents, tool settings) never enter this
// public repository: .gitignore hides them, this test stops a forced add.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const LOCAL =
  /(^|\/)(CLAUDE(\.local)?\.md|\.claude|\.superpowers)(\/|$)|^(docs\/superpowers|graphify-out)(\/|$)/;

test("no local working file is tracked", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
  assert.deepEqual(files.filter((f) => LOCAL.test(f)), []);
});
