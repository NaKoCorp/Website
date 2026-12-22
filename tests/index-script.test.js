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
    focus() { doc.activeElement = this; },
    select() {},
    ...extra,
  };
  return node;
}
let doc;

function page({ topicButtons = ["protocol"], tag: tagName = "protocol" } = {}) {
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
  const filterText = el();
  const filterClear = el({}, { tagName: "BUTTON" });
  const filterNote = el({ "data-label": "Filtered by the topic {tag}" });
  filterNote.hidden = true;
  filterNote.querySelector = (sel) => (sel === "[data-index-filter-text]" ? filterText : sel === "[data-index-filter-clear]" ? filterClear : null);
  const parts_ = { "[data-index-search]": input, "[data-index-filter]": filterNote };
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
  };
  sandbox.window = sandbox;
  return { sandbox, rows, list, topics, input, resultsTitle, body, filterNote, filterText, filterClear, count };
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
