// The foundation's copy (design/, written by sync.mjs of Barking-Cloud) and
// the drawn covers (covers/dist/, written by its covers.mjs): checked against
// their manifests, and read for the templates. Nothing here draws: a file
// that is missing or changed is repaired by running the tool again.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Paths are resolved from the repository root, whatever the working directory.
const REPO = fileURLToPath(new URL("..", import.meta.url));

const SYNC = "node design/scripts/sync.mjs website <site clone> --into design";
const COVERS = "node design/scripts/covers.mjs <site clone>";
const REDO_DESIGN = `copy the foundation again: from a Barking-Cloud checkout on main, run \`${SYNC}\``;
const REDO_COVERS = `draw the covers again: from a Barking-Cloud checkout on main, run \`${COVERS}\``;

// Scene ids, cover keys, languages, themes and icon names: lowercase words
// joined by hyphens. Anything else is never a file of the copy.
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ICON_SIZES = [12, 24, 36];
// The sky's own shapes: never the icon of a control.
const NOT_CONTROLS = new Set(["relay", "phone"]);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const posix = (path) => path.split(sep).join("/");

// The bytes the cover tool hashes: no byte-order mark, CRLF read as LF.
function descriptionBytes(bytes) {
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  return Buffer.from(body.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}

function readManifest(file, repair) {
  if (!existsSync(file)) return { problem: "missing" };
  try {
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (manifest && typeof manifest.files === "object" && manifest.files) return { manifest };
  } catch {
    // Reported below, with the command that repairs it.
  }
  return { problem: `damaged; ${repair}` };
}

// One message per listed file that is missing or changed, and per file of
// `dir` the manifest does not list (the manifest itself and a .DS_Store aside).
function checkFiles(root, dir, files, repair) {
  const problems = [];
  const base = join(root, dir);
  for (const [name, hash] of Object.entries(files)) {
    const file = join(base, name);
    if (!existsSync(file)) problems.push(`${dir}/${name}: missing; ${repair}`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`${dir}/${name}: changed by hand; ${repair}`);
  }
  for (const entry of readdirSync(base, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || entry.name === ".DS_Store") continue;
    const name = posix(relative(base, join(entry.parentPath, entry.name)));
    if (name !== "manifest.json" && !Object.hasOwn(files, name))
      problems.push(`${dir}/${name}: not in ${dir}/manifest.json; remove it, or ${repair}`);
  }
  return problems;
}

// Every file of design/ against design/manifest.json. Empty when all is well.
export function verifyDesign(root = ".") {
  const at = resolve(REPO, root);
  const { manifest, problem } = readManifest(join(at, "design/manifest.json"), REDO_DESIGN);
  if (problem === "missing") return [`design/manifest.json: missing; ${REDO_DESIGN}`];
  if (problem) return [`design/manifest.json: ${problem}`];
  return checkFiles(at, "design", manifest.files, REDO_DESIGN);
}

// Every file of covers/dist/ against covers/dist/manifest.json, each
// description against the hash it was drawn from, and the design copy the
// covers were drawn with against the one present. Empty when all is well.
export function verifyCovers(root = ".") {
  const at = resolve(REPO, root);
  const { manifest, problem } = readManifest(join(at, "covers/dist/manifest.json"), REDO_COVERS);
  if (problem === "missing") return [`covers/dist/manifest.json: missing; ${REDO_COVERS}`];
  if (problem) return [`covers/dist/manifest.json: ${problem}`];
  const problems = [];
  const design = join(at, "design/manifest.json");
  if (!existsSync(design) || sha256(readFileSync(design)) !== manifest.design)
    problems.push(
      `covers/dist/manifest.json: the covers were drawn with another copy of the foundation than design/manifest.json; ${REDO_COVERS}`,
    );
  problems.push(...checkFiles(at, "covers/dist", manifest.files, REDO_COVERS));
  const drawn = manifest.covers && typeof manifest.covers === "object" ? manifest.covers : {};
  const described = readdirSync(join(at, "covers"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => basename(entry.name, ".json"));
  for (const key of described) {
    const source = sha256(descriptionBytes(readFileSync(join(at, "covers", `${key}.json`))));
    const entry = drawn[key];
    if (!Object.hasOwn(drawn, key)) problems.push(`covers/${key}.json: not drawn yet; ${REDO_COVERS}`);
    else if (typeof entry?.source !== "string")
      problems.push(`covers/dist/manifest.json: the entry of "${key}" is damaged; ${REDO_COVERS}`);
    else if (entry.source !== source) problems.push(`covers/${key}.json: changed since it was drawn; ${REDO_COVERS}`);
  }
  for (const key of Object.keys(drawn))
    if (!described.includes(key)) problems.push(`covers/${key}.json: gone, but its cover is still drawn; ${REDO_COVERS}`);
  return problems;
}

// Reads a file of the copy, `rel` from the repository root. Every part of its
// name must be a NAME; the error names the file looked for.
function read(rel, parts) {
  const file = join(REPO, rel);
  if (!parts.every((part) => NAME.test(String(part))) || !existsSync(file)) throw new Error(`no such file: ${rel}`);
  return readFileSync(file, "utf8").trim();
}

// The live fragment of a shared scene, or its hero fragment.
export function sceneFragment(id, lang, { hero = false } = {}) {
  return read(`design/art/scenes/${id}${hero ? ".hero" : ""}.${lang}.html`, [id, lang]);
}

// "default" when the article asks for it or has no description of its own.
export function coverKeyOf(translationKey, cover) {
  if (cover === "default" || !NAME.test(String(translationKey))) return "default";
  return existsSync(join(REPO, "covers", `${translationKey}.json`)) ? translationKey : "default";
}

// The live fragment of an article's cover, or of the default cover.
export function coverFragment(key, lang) {
  const drawn = coverKeyOf(key);
  return read(`covers/dist/${drawn}.${lang}.html`, [drawn, lang]);
}

// The served URL of a shared scene's still, in Paper or in Ink.
export function sceneStill(id, theme) {
  read(`design/art/scenes/${id}.still-${theme}.svg`, [id, theme]);
  return `/assets/design/stills/${id}.still-${theme}.svg`;
}

// The served URL of a cover's still, in Paper or in Ink.
export function coverStill(key, theme) {
  read(`covers/dist/${key}.still-${theme}.svg`, [key, theme]);
  return `/assets/covers/${key}.still-${theme}.svg`;
}

// Sets the root <svg>'s width and height and adds its class.
function placed(svg, rel, size, className) {
  if (!/^<svg\b[^>]* width="\d+" height="\d+"/.test(svg)) throw new Error(`${rel}: not an <svg> with a width and a height`);
  return svg
    .replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`)
    .replace(/^<svg\b/, `<svg class="${className}"`);
}

// A pixel icon, inline: it takes the colour of the text around it.
export function iconSvg(name, size, { control = false } = {}) {
  const px = Number(size);
  if (!ICON_SIZES.includes(px)) throw new Error(`icon "${name}" at ${size} px: an icon is 12, 24 or 36 px`);
  if (control && NOT_CONTROLS.has(name)) throw new Error(`icon "${name}" is the sky's own shape, never the icon of a control`);
  const rel = `design/art/pictograms/${name}-icon.svg`;
  return placed(read(rel, [name]), rel, px, "icon");
}

// A pictogram's themed dot drawing, 48 px.
export function pictoSvg(name) {
  const rel = `design/art/pictograms/${name}.svg`;
  return placed(read(rel, [name]), rel, 48, "picto");
}
