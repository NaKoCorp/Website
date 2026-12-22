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

function page({ topicButtons = ["protocol"] } = {}) {
  const body = el();
  doc = { activeElement: body, body, listeners: {}, documentElement: { dataset: {} } };
  doc.addEventListener = (type, fn) => (doc.listeners[type] ??= []).push(fn);

  const rows = ["2026-12-01", "2026-11-20", "2026-11-18"].map((date, i) => {
    const li = el({ "data-date": `${date}T10:00:00Z`, "data-tags": i === 1 ? "protocol rust" : "barking", "data-search": `article ${i}` });
    const tag = el({ href: "https://site/en/blog/?topic=protocol" }, { href: "https://site/en/blog/?topic=protocol", tagName: "A" });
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
  tools.querySelector = (sel) => (sel === "[data-index-search]" ? input : null);
  tools.querySelectorAll = (sel) => (sel === "[data-topic]" ? topics : sel === "[data-order]" ? orders : []);
  const resultsTitle = el({ tabindex: "-1" });
  const empty = el();
  empty.querySelector = () => el();
  const parts = {
    "[data-index-tools]": tools,
    "[data-index-list]": list,
    "[data-index-feature]": el(),
    "[data-index-title]": el(),
    "[data-index-results-title]": resultsTitle,
    "[data-index-count]": el(),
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
  return { sandbox, rows, list, topics, input, resultsTitle, body };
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

test("a tag with no topic button of its own leaves the focus on the results heading", async () => {
  const template = await readFile("src/_includes/layouts/blog-index.njk", "utf8");
  assert.match(template, /<h2 class="visually-hidden" tabindex="-1" data-index-results-title hidden>/, "the heading can take the focus");
  const p = await run({ topicButtons: [] });
  p.rows[1].tag.focus();
  clickTag(p, p.rows[1]);
  assert.equal(doc.activeElement, p.resultsTitle);
  assert.notEqual(doc.activeElement, p.body);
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
