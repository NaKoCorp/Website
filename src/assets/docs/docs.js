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

  // A table wider than its column scrolls sideways (phones): .is-scrollable
  // shows a fade at its right edge, .at-end removes it once scrolled
  // through, and only then is it a tab stop (to scroll with keys). Figures
  // fit their column (a portrait drawing on phones); they are here only so
  // one that ever overflowed would still be reachable from the keyboard.
  var scrollState = function (f) {
    var over = f.scrollWidth - f.clientWidth;
    var scrollable = over > 1;
    f.classList.toggle("is-scrollable", scrollable);
    f.classList.toggle("at-end", f.scrollLeft >= over - 1);
    if (scrollable) f.setAttribute("tabindex", "0");
    else f.removeAttribute("tabindex");
  };
  var scrollers = document.querySelectorAll(".docs-figure, .prose .docs-table");
  each(scrollers, function (f) {
    scrollState(f);
    f.addEventListener("scroll", function () { scrollState(f); }, { passive: true });
  });
  window.addEventListener("resize", function () { each(scrollers, scrollState); });

  // Screenshots with a dark version (<picture> with <source data-theme-dark>):
  // without JS the picture follows the system setting; here it follows the
  // site's theme and its toggle. Same function as blog.js (duplicated: the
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
  // page (data-copy-label / data-copied-label); a polite live region says
  // "Copied" once. Without the Clipboard API there is no button.
  var labelled = document.querySelector("[data-copy-label]");
  var blocks = document.querySelectorAll(".code-block[data-copy]");
  if (labelled && blocks.length && navigator.clipboard && window.isSecureContext !== false) {
    var copyLabel = labelled.getAttribute("data-copy-label");
    var copiedLabel = labelled.getAttribute("data-copied-label");
    var live = document.createElement("span");
    live.className = "visually-hidden";
    live.setAttribute("aria-live", "polite");
    document.body.appendChild(live);
    var ICON_COPY = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/></svg>';
    var ICON_DONE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
    var label = function (button, done) {
      // The icons are constants; the label goes in as text.
      button.innerHTML = (done ? ICON_DONE : ICON_COPY) + "<span></span>";
      button.lastChild.textContent = done ? copiedLabel : copyLabel;
      button.classList.toggle("is-copied", done);
    };
    each(blocks, function (block) {
      var head = block.querySelector(".code-head");
      var code = block.querySelector("pre");
      if (!head || !code) return;
      var button = document.createElement("button");
      button.type = "button";
      button.className = "code-copy";
      label(button, false);
      var timer;
      button.addEventListener("click", function () {
        navigator.clipboard.writeText(code.textContent.replace(/\n$/, "")).then(function () {
          label(button, true);
          live.textContent = "";
          // A new text node each time, so a second copy is announced too.
          setTimeout(function () { live.textContent = copiedLabel; }, 50);
          clearTimeout(timer);
          timer = setTimeout(function () { label(button, false); }, 1500);
        }, function () {
          // Refused (permissions): select the command so it can be copied by hand.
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
