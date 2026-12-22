import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

// The blog index's script (src/assets/blog/index.js) run against a small
// stand-in for the page: just enough elements for what it touches. Focus
// follows the browser's rule: an element moved in the document while it, or
// something inside it, has the focus loses it to the body.
function el(attrs = {}, extra = {}) {
  const node = {
    attrs: { ...attrs },
    hidden: false,
    textContent: "",
    children: [],
    parent: null,
    listeners: {},
    classList: { toggle() {}, add() {}, remove() {} },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    hasAttribute(k) { return k in this.attrs; },
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
    contains(other) { for (let n = other; n; n = n.parent) if (n === this) return true; return false; },
    querySelector: () => null,
    querySelectorAll: () => [],
    scrollIntoView() {},
    // Where it sits on the page (page coordinates; the stand-in's window
    // reads them against its scrollY).
    rect: { top: 0, bottom: 0 },
    getBoundingClientRect() { return { top: this.rect.top - win.scrollY, bottom: this.rect.bottom - win.scrollY }; },
    focus() { doc.activeElement = this; },
    select() {},
    ...extra,
  };
  return node;
}
let doc;
let win;

function page({ topicButtons = ["protocol"], tag: tagName = "protocol", filterLine = true } = {}) {
  const body = el();
  doc = { activeElement: body, body, listeners: {}, documentElement: { dataset: {} } };
  doc.addEventListener = (type, fn) => (doc.listeners[type] ??= []).push(fn);

  const rows = ["2026-12-01", "2026-11-20", "2026-11-18"].map((date, i) => {
    const li = el({ "data-date": `${date}T10:00:00Z`, "data-tags": i === 1 ? "protocol rust" : "barking", "data-search": `article ${i}` });
    const href = `https://site/en/blog/?topic=${tagName}`;
    const tag = el({ href }, { href, tagName: "A" });
    tag.parent = li;
    tag.closest = (sel) => (sel === "a.tag" ? tag : null);
    li.children.push(tag);
    li.tag = tag;
    return li;
  });
  const list = el();
  list.querySelectorAll = (sel) => (sel === ".post-item" ? rows : []);
  list.appendChild = (li) => {
    if (li.contains(doc.activeElement)) doc.activeElement = body;
    li.parent = list;
  };
  rows.forEach((li) => (li.parent = list));

  const input = el({}, { value: "", tagName: "INPUT" });
  const topics = [el({ "data-topic": "" }), ...topicButtons.map((t) => el({ "data-topic": t }))];
  const orders = [el({ "data-order": "newest" }), el({ "data-order": "oldest" })];
  const tools = el({ "data-result-one": "1 article", "data-result-many": "{n} articles" });
  tools.hidden = true; // hidden in the markup until the script shows it
  const filterText = el();
  const filterClear = el({}, { tagName: "BUTTON" });
  const filterNote = el({ "data-label": "Filtered by the topic {tag}" });
  filterNote.hidden = true;
  filterNote.querySelector = (sel) => (sel === "[data-index-filter-text]" ? filterText : sel === "[data-index-filter-clear]" ? filterClear : null);
  // A page built before the sentence that names the tag has no filter line.
  const parts_ = { "[data-index-search]": input, ...(filterLine ? { "[data-index-filter]": filterNote } : {}) };
  tools.querySelector = (sel) => parts_[sel] ?? null;
  tools.querySelectorAll = (sel) => (sel === "[data-topic]" ? topics : sel === "[data-order]" ? orders : []);
  const resultsTitle = el();
  const count = el();
  const empty = el();
  empty.querySelector = () => el();
  const parts = {
    "[data-index-tools]": tools,
    "[data-index-list]": list,
    "[data-index-feature]": el(),
    "[data-index-title]": el(),
    "[data-index-results-title]": resultsTitle,
    "[data-index-count]": count,
    "[data-index-empty]": empty,
    "[data-index-clear]": el(),
  };
  const root = el();
  root.classes = [];
  root.classList = { toggle(c, on) { root.classes.push(`${c}:${on}`); }, add(c) { root.classes.push(c); }, remove() {} };
  root.querySelector = (sel) => parts[sel] ?? null;
  doc.querySelector = (sel) => (sel === "[data-index]" ? root : null);

  const sandbox = {
    document: doc,
    location: { search: "", pathname: "/en/blog/", hash: "" },
    history: { replaceState() {} },
    URL,
    URLSearchParams,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null },
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({ scrollPaddingTop: "85px" }),
    innerHeight: 800,
    scrollY: 0,
    scrolls: [],
    scrollTo(o) { sandbox.scrolls.push(o.top); sandbox.scrollY = o.top; },
  };
  sandbox.window = sandbox;
  win = sandbox;
  return { sandbox, root, rows, list, topics, input, resultsTitle, body, filterNote, filterText, filterClear, count, tools };
}

async function run(options) {
  const source = await readFile("src/assets/blog/index.js", "utf8");
  const p = page(options);
  vm.runInNewContext(source, p.sandbox);
  return p;
}

function clickTag(p, row) {
  const event = { target: row.tag, preventDefault() { event.prevented = true; } };
  for (const fn of p.list.listeners.click) fn(event);
  return event;
}

test("a tag pressed in the list filters in place and leaves the focus on the topic it chose", async () => {
  const p = await run();
  p.rows[1].tag.focus();
  const event = clickTag(p, p.rows[1]);
  assert.equal(event.prevented, true, "the tag filters in place");
  const protocol = p.topics.find((b) => b.getAttribute("data-topic") === "protocol");
  assert.equal(protocol.getAttribute("aria-pressed"), "true");
  assert.equal(doc.activeElement, protocol, "the focus is on the pressed topic, not lost to the page");
});

test("a tag with no topic button of its own is said in sight, and the focus goes to the control that clears it", async () => {
  // As #reliability or #p2p: a tag of one article only has no topic button.
  const p = await run({ topicButtons: ["protocol"], tag: "rust" });
  assert.equal(p.filterNote.hidden, true, "nothing is said while no tag filters");
  p.rows[1].tag.focus();
  clickTag(p, p.rows[1]);
  assert.equal(p.filterNote.hidden, false, "the page says which tag filters");
  assert.equal(p.filterText.textContent, "Filtered by the topic #rust");
  assert.ok(p.topics.every((b) => b.getAttribute("aria-pressed") === "false"), "no topic is pressed: the sentence says it");
  assert.equal(doc.activeElement, p.filterClear, "the focus is on a control in sight, not a hidden heading");
  assert.equal(p.count.textContent, "1 article", "the live region still says the count");
  // The control clears the tag; the focus goes to "All", pressed again.
  for (const fn of p.filterClear.listeners.click) fn({});
  assert.equal(p.filterNote.hidden, true);
  assert.equal(p.topics[0].getAttribute("aria-pressed"), "true");
  assert.equal(doc.activeElement, p.topics[0]);
  assert.ok(p.rows.every((li) => !li.hidden));
});

// A visitor who holds the blog index of an earlier release in cache gets the
// new script: the page lacks the line that names the filtering tag. The
// script stops before it changes anything, so the page stays the plain list.
test("on a page without the filter line, the script stops before it changes anything: the plain list stays", async () => {
  const p = await run({ filterLine: false });
  assert.equal(p.tools.hidden, true, "the tools stay hidden");
  assert.deepEqual(p.root.classes, [], "no class is set on the list");
  assert.ok(p.rows.every((li) => !li.hidden), "every article stays in the list");
  assert.equal(p.list.listeners.click, undefined, "no tag is wired to filter in place");
  assert.equal(p.input.listeners.input, undefined, "the search is not wired");
});

test("a tag with a topic button is said in sight too, the focus on its pressed topic", async () => {
  const p = await run();
  p.rows[1].tag.focus();
  clickTag(p, p.rows[1]);
  assert.equal(p.filterNote.hidden, false);
  assert.equal(p.filterText.textContent, "Filtered by the topic #protocol");
  assert.equal(doc.activeElement, p.topics.find((b) => b.getAttribute("data-topic") === "protocol"));
});

test("the sentence and its control are in the tools, hidden without a script, in both languages", async () => {
  const template = await readFile("src/_includes/layouts/blog-index.njk", "utf8");
  const tools = /<div class="index-tools"[\s\S]*?data-index-tools hidden[\s\S]*?\n  <\/div>/.exec(template)?.[0] ?? "";
  assert.match(tools, /<p class="index-filter" data-index-filter data-label="\{\{ l\.filteredBy \}\}" hidden>/);
  assert.match(tools, /<button type="button" class="index-clear" data-index-filter-clear>\{% icon "cross", 12, "control" %\}<span>\{\{ l\.clearTopic \}\}<\/span><\/button>/);
  const { labels } = await import("../lib/i18n.js");
  for (const lang of ["en", "fr"]) {
    assert.match(labels[lang].filteredBy, /\{tag\}/, lang);
    assert.ok(labels[lang].clearTopic, lang);
  }
  assert.notEqual(labels.en.clearTopic, labels.fr.clearTopic);
});

test("no single character key moves the focus: the page keeps the browser's own keys", async () => {
  const p = await run();
  assert.deepEqual(doc.listeners.keydown ?? [], [], "index.js listens to no key on the whole document");
  assert.equal(doc.activeElement, p.body);
});

test("no page announces a \"/\" shortcut it does not have", async () => {
  const template = await readFile("src/_includes/layouts/blog-index.njk", "utf8");
  assert.doesNotMatch(template, /index-key|searchKey|<kbd/);
  const i18n = await readFile("lib/i18n.js", "utf8");
  assert.doesNotMatch(i18n, /searchKey/);
  const css = await readFile("src/assets/blog/blog.css", "utf8");
  assert.doesNotMatch(css, /\.index-key/);
});

// The page as it lays out: the tools from `tools`, the pressed topic and the
// line naming the tag (with its clear control) where given, page px.
function layout(p, { tools, topic, note, clear, height }) {
  p.sandbox.innerHeight = height;
  p.tools.rect = tools;
  p.filterNote.rect = note;
  p.filterClear.rect = clear;
  const protocol = p.topics.find((b) => b.getAttribute("data-topic") === "protocol");
  if (protocol && topic) protocol.rect = topic;
}
const seen = (p, el) => el.rect.top - 8 >= p.sandbox.scrollY + 85 && el.rect.bottom + 8 <= p.sandbox.scrollY + p.sandbox.innerHeight;

test("after a tag, the focused control and the line naming the tag are brought into view below the header", async () => {
  // Normal text, 1280 x 800: the tools' top goes under the header, as before.
  let p = await run({ topicButtons: [], tag: "rust" });
  layout(p, { tools: { top: 600, bottom: 760 }, note: { top: 720, bottom: 756 }, clear: { top: 720, bottom: 756 }, height: 800 });
  clickTag(p, p.rows[1]);
  assert.deepEqual(p.sandbox.scrolls, [600 - 85]);
  assert.ok(seen(p, p.filterClear) && seen(p, p.filterNote));
  // Large text, 320 x 640: the tools (search, order, eight topics, the line)
  // are taller than the screen; the page goes on until the line and its
  // control are wholly in view, not under the header.
  p = await run({ topicButtons: [], tag: "rust" });
  layout(p, { tools: { top: 900, bottom: 1960 }, note: { top: 1830, bottom: 1960 }, clear: { top: 1906, bottom: 1960 }, height: 640 });
  clickTag(p, p.rows[1]);
  assert.equal(doc.activeElement, p.filterClear);
  assert.ok(seen(p, p.filterClear), `the control in view at ${p.sandbox.scrollY}`);
  assert.ok(seen(p, p.filterNote), "the line naming the tag in view");
  // A topic pressed: it and the line are both in view when they fit.
  p = await run();
  layout(p, { tools: { top: 900, bottom: 1960 }, topic: { top: 1560, bottom: 1604 }, note: { top: 1830, bottom: 1960 }, clear: { top: 1906, bottom: 1960 }, height: 640 });
  clickTag(p, p.rows[1]);
  const protocol = p.topics.find((b) => b.getAttribute("data-topic") === "protocol");
  assert.equal(doc.activeElement, protocol);
  assert.ok(seen(p, protocol) && seen(p, p.filterNote));
  // Too tall for both: the focused topic comes first.
  p = await run();
  layout(p, { tools: { top: 900, bottom: 2400 }, topic: { top: 1300, bottom: 1344 }, note: { top: 2200, bottom: 2400 }, clear: { top: 2340, bottom: 2400 }, height: 640 });
  clickTag(p, p.rows[1]);
  assert.ok(seen(p, p.topics.find((b) => b.getAttribute("data-topic") === "protocol")));
});
