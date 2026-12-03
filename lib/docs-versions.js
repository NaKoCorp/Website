// Which Barking releases the documentation covers. Pure: the network and the
// disk are scripts/fetch-docs.js's business.

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

const parse = (v) => {
  const m = SEMVER.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * From `git ls-remote --tags` refs (`refs/tags/v0.11.2`, `v0.11.2^{}`), the
 * highest patch of each minor with floor <= version <= latest, newest first.
 * Pre-releases and anything that is not vX.Y.Z are ignored.
 */
export function pickReleases(tags, floor, latest) {
  const lo = parse(floor);
  const hi = parse(latest);
  if (!lo || !hi) throw new Error(`floor and latest must be X.Y.Z, got ${floor} and ${latest}`);
  const best = new Map();
  for (const tag of tags) {
    const name = tag.replace(/^refs\/tags\//, "");
    if (!name.startsWith("v")) continue;
    const version = parse(name.slice(1));
    if (!version || compare(version, lo) < 0 || compare(version, hi) > 0) continue;
    const id = `${version[0]}.${version[1]}`;
    if (!best.has(id) || compare(version, best.get(id)) > 0) best.set(id, version);
  }
  return [...best]
    .sort(([, a], [, b]) => compare(b, a))
    .map(([id, v]) => ({ id, release: v.join(".") }));
}
