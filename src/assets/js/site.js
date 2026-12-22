// Homepage motion, optional: the page is complete without this file. The
// scenes play by themselves (sky.js, loaded by the layout).
// The strings of each language are in the HTML (src/_data/home.js), and the
// language is a link (partials/lang-switch.njk), so nothing here translates.
(function () {
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Scroll reveals. They are hidden only under html.js (set inline by
  // home.njk when IntersectionObserver exists) and without reduced motion
  // (site.css, MOTION); .in shows them.
  var reveals = document.querySelectorAll(".reveal");
  function show(el) { el.classList.add("in"); }
  if ("IntersectionObserver" in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { show(e.target); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(show);
  }
})();
