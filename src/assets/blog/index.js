// Blog list tools: search, topic, order, and a "Read" mark on the articles
// this browser has read. The state lives in the URL (?q=, ?topic=,
// ?order=oldest), so a filtered list can be shared. Everything here is an
// enhancement: without JS the page is the plain list, newest first.
(function () {
  var root = document.querySelector("[data-index]");
  if (!root) return;

  // The covers' stills (<picture> with <source data-theme-dark>), as the
  // screenshots of an article (blog.js): without JS each picture follows the
  // system setting; here it follows the site's theme and the theme toggle,
  // before the list or the tile can show, so only the matching still loads.
  var html = document.documentElement;
  var darkSources = root.querySelectorAll("source[data-theme-dark]");
  function syncStills() {
    var media = html.dataset.theme === "dark" ? "all" : "not all";
    for (var i = 0; i < darkSources.length; i++) darkSources[i].media = media;
  }
  if (darkSources.length) {
    syncStills();
    if (window.MutationObserver) {
      new MutationObserver(syncStills).observe(html, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  var tools = root.querySelector("[data-index-tools]");
  if (!tools) return;

  var input = tools.querySelector("[data-index-search]");
  var topicButtons = Array.prototype.slice.call(tools.querySelectorAll("[data-topic]"));
  var orderButtons = Array.prototype.slice.call(tools.querySelectorAll("[data-order]"));
  var list = root.querySelector("[data-index-list]");
  var feature = root.querySelector("[data-index-feature]");
  var title = root.querySelector("[data-index-title]");
  // While the list is filtered, the card and "More articles" hide: this
  // heading (visually hidden) keeps one above the results.
  var resultsTitle = root.querySelector("[data-index-results-title]");
  var count = root.querySelector("[data-index-count]");
  // The tag that filters, said in sight with the control that clears it.
  var filterNote = tools.querySelector("[data-index-filter]");
  var filterText = filterNote && filterNote.querySelector("[data-index-filter-text]");
  var filterClear = filterNote && filterNote.querySelector("[data-index-filter-clear]");
  // No result: one tile (the quiet sky, a sentence, the clear button) in
  // place of the card and the list.
  var empty = root.querySelector("[data-index-empty]");
  var clearAll = root.querySelector("[data-index-clear]");
  // A page of an earlier release (held in a cache) may lack a part this
  // script needs: it stops here, before it changes anything, and the page
  // stays the plain list it is without a script.
  if (!input || !list || !count || !filterText || !filterClear || !empty || !empty.querySelector("p") || !clearAll) return;
  var items = Array.prototype.slice.call(list.querySelectorAll(".post-item"));

  // Accents and case do not count: "securite" finds "sécurité".
  function fold(s) {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  items.forEach(function (li) { li._text = fold(li.getAttribute("data-search")); });

  var params = new URLSearchParams(location.search);
  var state = {
    q: params.get("q") || "",
    topic: params.get("topic") || "",
    order: params.get("order") === "oldest" ? "oldest" : "newest"
  };
  // A shared link may name a tag that has no button yet: it still filters.
  if (state.topic && !items.some(function (li) { return (" " + li.getAttribute("data-tags") + " ").indexOf(" " + state.topic + " ") !== -1; })) state.topic = "";
  input.value = state.q;

  function writeUrl() {
    var p = new URLSearchParams();
    if (state.q.trim()) p.set("q", state.q.trim());
    if (state.topic) p.set("topic", state.topic);
    if (state.order === "oldest") p.set("order", "oldest");
    var qs = p.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
  }

  function apply() {
    var words = fold(state.q).split(/\s+/).filter(Boolean);
    var filtered = words.length > 0 || state.topic !== "" || state.order === "oldest";
    root.classList.toggle("is-filtered", filtered);
    var shown = 0;
    items.forEach(function (li) {
      var tags = (li.getAttribute("data-tags") || "").split(" ");
      var ok = (!state.topic || tags.indexOf(state.topic) !== -1) &&
        words.every(function (w) { return li._text.indexOf(w) !== -1; });
      li.hidden = !ok;
      if (ok) shown++;
    });

    if (feature) feature.hidden = filtered;
    if (title) title.hidden = filtered;
    // With no result the tile stands alone: no heading over an empty list.
    if (resultsTitle) resultsTitle.hidden = !filtered || shown === 0;
    list.hidden = shown === 0;

    var sorted = items.slice().sort(function (a, b) {
      // data-date is a full UTC timestamp: same-day articles keep their order.
      var d = a.getAttribute("data-date").localeCompare(b.getAttribute("data-date"));
      return state.order === "oldest" ? d : -d;
    });
    sorted.forEach(function (li) { list.appendChild(li); });

    topicButtons.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-topic") === state.topic)); });
    filterNote.hidden = !state.topic;
    filterText.textContent = state.topic ? filterNote.getAttribute("data-label").replace("{tag}", "#" + state.topic) : "";
    orderButtons.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-order") === state.order)); });

    // The count is the live region: with no result it says the empty
    // state's text, which shows below it, so the count itself hides.
    if (filtered && shown > 0) {
      count.textContent = shown === 1 ? tools.getAttribute("data-result-one")
        : tools.getAttribute("data-result-many").replace("{n}", shown);
    } else if (shown === 0) {
      count.textContent = empty.querySelector("p").textContent;
    } else {
      count.textContent = "";
    }
    count.classList.toggle("visually-hidden", shown === 0);
    empty.hidden = shown !== 0;
    writeUrl();
  }

  var typing;
  input.addEventListener("input", function () {
    clearTimeout(typing);
    typing = setTimeout(function () { state.q = input.value; apply(); }, 120);
  });
  input.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && input.value) { e.preventDefault(); input.value = ""; state.q = ""; apply(); }
  });
  topicButtons.forEach(function (b) {
    b.addEventListener("click", function () {
      var t = b.getAttribute("data-topic");
      state.topic = state.topic === t ? "" : t;
      apply();
    });
  });
  orderButtons.forEach(function (b) {
    b.addEventListener("click", function () { state.order = b.getAttribute("data-order"); apply(); });
  });
  // A tag in the list links to ?topic=<tag>: here, it filters in place.
  list.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.tag");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var t = new URL(a.href).searchParams.get("topic");
    if (!t) return;
    e.preventDefault();
    state.topic = t;
    apply();
    // Sorting the list moved the row that held the focus, and the browser
    // dropped it to the page: it goes to the topic just pressed, else to the
    // control that clears the tag, beside the sentence that names it; the
    // next Tab goes on from there to the results.
    var pressed = topicButtons.filter(function (b) { return b.getAttribute("data-topic") === t; })[0];
    var target = pressed || filterClear;
    target.focus({ preventScroll: true });
    reveal(target);
  });
  // Brings the focused control and the sentence naming the tag into view,
  // below the sticky header (the page's scroll padding) and with room for
  // the focus ring. The tools' top goes to the top of the screen, as
  // before, when both then fit; with large text on a short screen the tools
  // are taller than it, so the page scrolls only as far as the sentence and
  // the control need, and if even they do not fit, the control comes first.
  function reveal(target) {
    var ring = 8;
    var pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    var y0 = window.scrollY;
    function box(el) { var r = el.getBoundingClientRect(); return { top: r.top + y0, bottom: r.bottom + y0 }; }
    var a = box(target), n = box(filterNote);
    var top = Math.min(a.top, n.top) - ring, bottom = Math.max(a.bottom, n.bottom) + ring;
    var room = window.innerHeight;
    var y = box(tools).top - pad;
    if (bottom > y + room) y = bottom - room;
    if (top < y + pad) y = a.top - ring - pad;
    window.scrollTo({ top: Math.max(0, y), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  // Clearing the tag keeps the search and the order; the focus goes to
  // "All", now pressed, else to the search field.
  filterClear.addEventListener("click", function () {
    state.topic = "";
    apply();
    (topicButtons[0] || input).focus();
  });
  clearAll.addEventListener("click", function () {
    state = { q: "", topic: "", order: "newest" };
    input.value = "";
    apply();
    input.focus();
  });

  // Articles read in this browser (blog.js records them on the article page).
  try {
    var read = JSON.parse(localStorage.getItem("nakocorp-read") || "[]");
    if (Array.isArray(read) && read.length) {
      Array.prototype.forEach.call(root.querySelectorAll("[data-read-key]"), function (el) {
        if (read.indexOf(el.getAttribute("data-read-key")) !== -1) el.hidden = false;
      });
    }
  } catch (e) {}

  tools.hidden = false;
  apply();
})();
