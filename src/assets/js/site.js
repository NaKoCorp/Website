// Homepage motion, both optional: the page is complete without this file.
// The strings of each language are in the HTML (src/_data/home.js), and the
// language is a link (partials/lang-switch.njk), so nothing here translates.
(function () {
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasIO = "IntersectionObserver" in window;

  // Scroll reveals. They are hidden only under html.js (set inline by
  // home.njk when IntersectionObserver exists) and without reduced motion
  // (site.css, MOTION); .in shows them.
  var reveals = document.querySelectorAll(".reveal");
  function show(el) { el.classList.add("in"); }
  if (hasIO && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { show(e.target); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(show);
  }

  // Mesh diagram: the packet's trip plays twice when the figure first comes
  // into view, the links flowing with it, then everything rests on the last
  // frame (the packet at Bob), which is also what is drawn without motion.
  var mesh = document.getElementById("mesh");
  var trip = mesh && mesh.querySelector(".packet-move animateMotion");
  if (!trip || reduce || !hasIO || typeof trip.beginElement !== "function") return;
  var moving = mesh.querySelector(".packet-move");
  var rest = mesh.querySelector(".packet-rest");
  var seen = new IntersectionObserver(function (entries) {
    if (!entries.some(function (e) { return e.isIntersecting; })) return;
    seen.disconnect();
    rest.setAttribute("visibility", "hidden");
    moving.removeAttribute("visibility");
    mesh.classList.add("is-playing");
    trip.beginElement();
  }, { threshold: 0.4 });
  seen.observe(mesh);
})();
