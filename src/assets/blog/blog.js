// Reading aids for article pages: progress bar, table of contents with the
// current section, copy buttons on code blocks, and the one-time reveal of
// figures. Everything here is an
// enhancement: without JS the article reads the same, minus these aids.
(function () {
  var article = document.querySelector("[data-article]");
  if (!article) return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Screenshots with a dark version (<picture> with <source data-theme-dark>):
  // without JS the picture follows the system setting; here it follows the
  // site's theme, and the theme toggle, so only the matching image shows.
  var root = document.documentElement;
  var darkSources = article.querySelectorAll("source[data-theme-dark]");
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

  // Progress: share of the article body scrolled past the top of the viewport.
  var bar = document.querySelector("[data-progress]");
  var body = article.querySelector(".prose");
  function progress() {
    if (!bar || !body) return;
    var r = body.getBoundingClientRect();
    var total = r.height - window.innerHeight * 0.6;
    var done = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 1;
    bar.style.transform = "scaleX(" + done.toFixed(4) + ")";
    if (done > 0.6) markRead();
  }

  // Once most of the article has been scrolled past, remember it in this
  // browser: the blog list then marks it "Read". Nothing leaves the browser.
  var key = article.getAttribute("data-key");
  var marked = false;
  function markRead() {
    if (marked || !key) return;
    marked = true;
    try {
      var read = JSON.parse(localStorage.getItem("nakocorp-read") || "[]");
      if (!Array.isArray(read)) read = [];
      if (read.indexOf(key) === -1) { read.push(key); localStorage.setItem("nakocorp-read", JSON.stringify(read)); }
    } catch (e) {}
  }

  // Table of contents: built from the h2 ids the build adds.
  var toc = document.querySelector("[data-toc]");
  var heads = body ? Array.prototype.slice.call(body.querySelectorAll("h2[id]")) : [];
  var links = [];
  if (toc && heads.length > 2) {
    var list = toc.querySelector("ol");
    heads.forEach(function (h) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent;
      li.appendChild(a);
      list.appendChild(li);
      links.push(a);
    });
    toc.hidden = false;
  }
  function current() {
    if (!links.length) return;
    var line = window.innerHeight * 0.3;
    var idx = 0;
    heads.forEach(function (h, i) { if (h.getBoundingClientRect().top < line) idx = i; });
    links.forEach(function (a, i) {
      if (i === idx) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
  }

  var queued = false;
  function onScroll() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; progress(); current(); });
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();

  // Copy buttons on code blocks, as in the docs: in the bar of a terminal
  // block, else over the block's corner. The labels come from the page
  // (data-copy-label / data-copied-label); a status region says "Copied".
  // Without the Clipboard API there is no button.
  var copyLabel = article.getAttribute("data-copy-label");
  var copiedLabel = article.getAttribute("data-copied-label");
  var codes = article.querySelectorAll(".prose pre");
  if (copyLabel && codes.length && navigator.clipboard && window.isSecureContext !== false) {
    var status = document.createElement("span");
    status.className = "visually-hidden";
    status.setAttribute("role", "status");
    document.body.appendChild(status);
    var ICON_COPY = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5"/></svg>';
    var ICON_DONE = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
    var setLabel = function (button, done) {
      // The icons are constants; the label goes in as text.
      button.innerHTML = (done ? ICON_DONE : ICON_COPY) + "<span></span>";
      button.lastChild.textContent = done ? copiedLabel : copyLabel;
      button.classList.toggle("is-copied", done);
    };
    Array.prototype.forEach.call(codes, function (pre) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "copy-code";
      setLabel(button, false);
      var bar = pre.parentNode.classList.contains("term") && pre.parentNode.querySelector(".term-bar");
      if (bar) {
        bar.appendChild(button);
      } else {
        var wrap = document.createElement("div");
        wrap.className = "code-wrap";
        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(pre);
        wrap.appendChild(button);
      }
      var timer;
      button.addEventListener("click", function () {
        navigator.clipboard.writeText(pre.textContent.replace(/\n$/, "")).then(function () {
          setLabel(button, true);
          status.textContent = "";
          // A new text node each time, so a second copy is announced too.
          setTimeout(function () { status.textContent = copiedLabel; }, 50);
          clearTimeout(timer);
          timer = setTimeout(function () { setLabel(button, false); status.textContent = ""; }, 1500);
        }, function () {
          // Refused (permissions): select the code so it can be copied by hand.
          var range = document.createRange();
          range.selectNodeContents(pre);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        });
      });
    });
  }

  // Figures below the fold settle in once, as they enter the viewport.
  if (!reduce && "IntersectionObserver" in window) {
    var figures = article.querySelectorAll(".prose figure, .prose .reveal");
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -10% 0px" });
    Array.prototype.forEach.call(figures, function (f) {
      if (f.getBoundingClientRect().top > window.innerHeight) { f.classList.add("will-reveal"); io.observe(f); }
    });
  }
})();
