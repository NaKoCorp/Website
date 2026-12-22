// Network map page: how old the census is. The page reads fine without it.
(function () {
  var STALE_SECS = 3 * 3600;
  var JUST_NOW = { en: "just now", fr: "à l’instant" };

  var status = document.querySelector(".net-status[data-generated]");
  if (status) {
    var generated = Number(status.getAttribute("data-generated"));
    var lang = status.getAttribute("data-lang") || "en";
    var time = status.querySelector("time");
    var absolute = time.textContent;
    var rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });

    var tick = function () {
      var age = Math.max(0, Date.now() / 1000 - generated);
      // Whole units only, rounded down: 59 minutes stays "59 minutes ago",
      // never "60 minutes ago", and the first minute reads "just now".
      var text = age < 60 ? JUST_NOW[lang] || JUST_NOW.en
        : age < 3600 ? rtf.format(-Math.floor(age / 60), "minute")
        : age < 86400 ? rtf.format(-Math.floor(age / 3600), "hour")
        : rtf.format(-Math.floor(age / 86400), "day");
      time.textContent = text;
      time.title = absolute;
      var stale = age > STALE_SECS;
      status.classList.toggle("is-stale", stale);
      status.querySelector(".net-fresh").hidden = stale;
      status.querySelector(".net-stale").hidden = !stale;
    };
    tick();
    var timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", function () {
      clearInterval(timer);
      if (!document.hidden) { tick(); timer = setInterval(tick, 60000); }
    });
  }
})();
