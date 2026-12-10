// Documentation pages: copy buttons, the step rail and "On this page" current
// item, the one-time reveal of figures, screenshots that follow the theme and
// a version menu that closes like a menu. Everything works without it: the
// pages read the same, minus these aids.
(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };

  // Figures first, so an error further down cannot leave them hidden.
  // Below the fold they settle in once as they enter the viewport; any
  // other (already on screen, reduced motion, no observer) is revealed now.
  // ("is-pending", not blog.js's "will-reveal": blog.css hides a
  // .prose .will-reveal until it gets blog.js's "in".) Then the steps no
  // longer need docs.njk's "docs-wait" hold: a revealed figure animates
  // from its first frame, a pending one is hidden whole.
  var figures = document.querySelectorAll(".docs-figure");
  if (figures.length) {
    if (reduce || !("IntersectionObserver" in window)) {
      each(figures, function (f) { f.classList.add("is-revealed"); });
    } else {
      var reveal = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add("is-revealed"); reveal.unobserve(e.target); }
        });
      }, { rootMargin: "0px 0px -10% 0px" });
      each(figures, function (f) {
        if (f.getBoundingClientRect().top > window.innerHeight) { f.classList.add("is-pending"); reveal.observe(f); }
        else f.classList.add("is-revealed");
      });
    }
  }
  root.classList.remove("docs-wait");

  // A table or code block wider than its column scrolls sideways (phones):
  // only then is it a tab stop (to scroll with keys), named as a region by
  // the heading it sits under. A table's .is-scrollable shows a fade at its
  // right edge, .at-end removes it once scrolled through. Figures fit their
  // column (a portrait drawing on narrow columns) and are named by their
  // title; they are here only so one that ever overflowed would still be
  // reachable from the keyboard.
  var article = document.querySelector(".docs-main");
  var labelOf = function (f) {
    if (f.classList.contains("docs-figure") || !article) return null;
    var kind = article.getAttribute(f.tagName === "PRE" ? "data-code-label" : "data-table-label") || "";
    // The heading this block sits under: the closest one before it among
    // the prose's children.
    var el = f;
    while (el.parentElement && !el.parentElement.classList.contains("prose")) el = el.parentElement;
    while (el && !/^H[2-4]$/.test(el.tagName)) el = el.previousElementSibling;
    var heading = el ? el.textContent.trim() : "";
    return heading ? kind + ", " + heading : kind;
  };
  var scrollState = function (f) {
    var over = f.scrollWidth - f.clientWidth;
    var scrollable = over > 1;
    f.classList.toggle("is-scrollable", scrollable);
    f.classList.toggle("at-end", f.scrollLeft >= over - 1);
    var label = labelOf(f);
    if (scrollable) {
      f.setAttribute("tabindex", "0");
      if (label) { f.setAttribute("role", "region"); f.setAttribute("aria-label", label); }
    } else {
      f.removeAttribute("tabindex");
      if (label) { f.removeAttribute("role"); f.removeAttribute("aria-label"); }
    }
  };
  var scrollers = document.querySelectorAll(".docs-figure, .prose .docs-table, .prose pre");
  each(scrollers, function (f) {
    scrollState(f);
    f.addEventListener("scroll", function () { scrollState(f); }, { passive: true });
  });
  window.addEventListener("resize", function () { each(scrollers, scrollState); });

  // Screenshots with a dark version (<picture> with <source data-theme-dark>):
  // without JS the page and the picture both follow the system setting;
  // here the picture follows the site's theme (which may be a stored
  // override of it) and its toggle. Same function as blog.js (duplicated: the
  // two scripts load on different pages and share no module).
  var darkSources = document.querySelectorAll("source[data-theme-dark]");
  function syncShots() {
    var media = root.dataset.theme === "dark" ? "all" : "not all";
    for (var i = 0; i < darkSources.length; i++) darkSources[i].media = media;
  }
  if (darkSources.length) {
    syncShots();
    if (window.MutationObserver) {
      new MutationObserver(syncShots).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  // Copy buttons in the head of each shell block. The labels come from the
  // page (data-copy-label, data-copied-label, data-copy-failed-label, and
  // data-copy-name, the button's name); a polite live region says "Copied"
  // or "Copy failed". The command is the block's innerText, so its line
  // breaks are kept. Without the Clipboard API there is no button.
  var labelled = document.querySelector("[data-copy-label]");
  var blocks = document.querySelectorAll(".code-block[data-copy]");
  if (labelled && blocks.length && navigator.clipboard && window.isSecureContext !== false) {
    var copyLabel = labelled.getAttribute("data-copy-label");
    var copiedLabel = labelled.getAttribute("data-copied-label");
    var failedLabel = labelled.getAttribute("data-copy-failed-label") || copyLabel;
    var copyName = labelled.getAttribute("data-copy-name");
    var live = document.createElement("span");
    live.className = "visually-hidden";
    live.setAttribute("role", "status");
    document.body.appendChild(live);
    var ICON_COPY = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/></svg>';
    var ICON_DONE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
    // state: "copied", "failed" or none.
    var label = function (button, state) {
      // The icons are constants; the label goes in as text.
      button.innerHTML = (state === "copied" ? ICON_DONE : ICON_COPY) + "<span></span>";
      button.lastChild.textContent = state === "copied" ? copiedLabel : state === "failed" ? failedLabel : copyLabel;
      button.classList.toggle("is-copied", state === "copied");
      button.classList.toggle("is-failed", state === "failed");
    };
    // The same message twice in a row differs by a no-break space, so it is
    // announced again.
    var announce = function (message) {
      live.textContent = live.textContent === message ? message + "\u00a0" : message;
    };
    each(blocks, function (block) {
      var head = block.querySelector(".code-head");
      var code = block.querySelector("pre");
      if (!head || !code) return;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "code-copy";
      if (copyName) button.setAttribute("aria-label", copyName);
      label(button);
      var timer;
      var report = function (state) {
        label(button, state);
        announce(state === "copied" ? copiedLabel : failedLabel);
        clearTimeout(timer);
        timer = setTimeout(function () { label(button); }, state === "copied" ? 1500 : 3000);
      };
      button.addEventListener("click", function () {
        navigator.clipboard.writeText(code.innerText.replace(/\n+$/, "")).then(function () {
          report("copied");
        }, function () {
          // Refused (permissions): say so, and select the command so it can
          // be copied by hand.
          report("failed");
          var range = document.createRange();
          range.selectNodeContents(code);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        });
      });
      head.appendChild(button);
    });
  }

  // Reading line, a third down the viewport (under the sticky bars): the
  // "On this page" link of the last heading above it, and in each step rail
  // the last step whose top passed it (until it scrolls away), are current.
  // The observers only say when something crosses the line; the choice is
  // made from the positions then.
  var prose = document.querySelector(".docs-main .prose");
  var heads = prose ? Array.prototype.slice.call(prose.querySelectorAll("h2[id]")) : [];
  var tocLinks = document.querySelectorAll(".docs-onpage a[href^='#'], .docs-onpage-top a[href^='#']");
  var rails = prose ? Array.prototype.slice.call(prose.querySelectorAll("ol.steps")) : [];
  var steps = [];
  rails.forEach(function (ol) {
    each(ol.children, function (li) { if (li.tagName === "LI") steps.push(li); });
  });

  function update() {
    var line = window.innerHeight * 0.35;
    if (tocLinks.length && heads.length) {
      var id = heads[0].id;
      heads.forEach(function (h) { if (h.getBoundingClientRect().top < line) id = h.id; });
      // At the very bottom the last heading may never reach the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) id = heads[heads.length - 1].id;
      each(tocLinks, function (a) {
        if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
    }
    rails.forEach(function (ol) {
      var current = null;
      each(ol.children, function (li) {
        var r = li.getBoundingClientRect();
        if (r.top < line && r.bottom > 0) current = li;
      });
      each(ol.children, function (li) { li.classList.toggle("is-current", li === current); });
    });
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; update(); });
  }
  if ((heads.length && tocLinks.length) || steps.length) {
    if ("IntersectionObserver" in window) {
      // The band above the reading line: crossing its bottom edge (the line)
      // or its top edge (the top of the viewport) is a change.
      var io = new IntersectionObserver(schedule, { rootMargin: "0px 0px -65% 0px", threshold: [0, 1] });
      heads.concat(steps).forEach(function (el) { io.observe(el); });
      // The last heading at the bottom of the page.
      var foot = document.querySelector(".docs-pager") || document.querySelector(".site-footer");
      if (foot) new IntersectionObserver(schedule).observe(foot);
      window.addEventListener("resize", schedule);
    }
    update();
  }

  // Version menu: Escape closes it (focus back on its summary), and so does
  // a click or focus elsewhere.
  var menu = document.querySelector(".docs-version");
  if (menu) {
    var summary = menu.querySelector("summary");
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.open) { menu.open = false; summary.focus(); }
    });
    var outside = function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
  }
})();
