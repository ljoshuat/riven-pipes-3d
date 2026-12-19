/* Riven "The build" slides.
   Finds [data-riven-slides]. Its .build-slides-stage holds one row per environment (image + text, the same
   build-grid / build-layout markup as the first row). With room on screen, the stage pins and the rows sit on top of
   each other: as the visitor scrolls, each next image wipes up from the bottom over the last one and its text takes
   over. The script only sets two numbers per row (--wipe and --out, 0-1); the look lives in the build-slides class.
   Without the script, with reduced motion, or when a row is taller than the screen, the rows simply stack. */
(function () {
  "use strict";
  var SEG = 1.0;    // scroll per change of slide, in screen heights
  var LEAD = 0.14;  // share of each change spent holding still before and after the wipe

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(t) { return t * t * (3 - 2 * t); }

  function init(root) {
    var stage = root.querySelector(".build-slides-stage");
    if (!stage) return;
    var rows = [].slice.call(stage.children).filter(function (el) { return el.nodeType === 1; });
    var n = rows.length;
    var inBuilder = /[?&]bricks=run\b/.test(location.search) || document.documentElement.classList.contains("bricks-is-builder");
    if (n < 2 || inBuilder) return;
    var reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

    function probeEl(h) {   // measures a CSS length in pixels
      var el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:absolute;left:0;top:0;width:0;visibility:hidden;pointer-events:none;" + h;
      root.appendChild(el);
      return el;
    }
    var head = probeEl("height:var(--header-height, 0px)");
    var small = probeEl("height:100vh;height:100svh");   // the screen with phone toolbars showing: doesn't change as they hide

    var on = false, T = 0, span = 1, raf = 0, vw = 0, vh = 0;

    function off() {
      on = false;
      root.classList.remove("is-slider");
      root.style.height = ""; stage.style.top = "";
      rows.forEach(function (r) { r.style.removeProperty("--wipe"); r.style.removeProperty("--out"); r.style.zIndex = ""; });
    }
    function layout() {
      vw = window.innerWidth; vh = window.innerHeight;
      if (reduce && reduce.matches) { off(); return; }
      root.classList.add("is-slider");
      root.style.height = ""; stage.style.top = "";
      var sh = Math.min(small.offsetHeight || vh, vh), hh = head.offsetHeight, H = stage.offsetHeight, room = sh - hh;
      if (H > room - 16) { off(); return; }   // a row doesn't fit on this screen: stack them instead
      T = Math.round(hh + (room - H) / 2);   // centre the stage in the room below the site header
      span = Math.round(sh * SEG) * (n - 1);
      root.style.height = (H + span) + "px";
      stage.style.top = T + "px";
      rows.forEach(function (r, i) { r.style.zIndex = i + 1; });
      on = true;
      update();
    }
    function update() {
      raf = 0;
      if (!on) return;
      var top = root.getBoundingClientRect().top;
      var s = clamp((T - top) / span) * (n - 1);
      rows[0].style.setProperty("--wipe", 1);
      for (var k = 1; k < n; k++) {
        var t = ease(clamp((s - (k - 1) - LEAD) / (1 - 2 * LEAD)));
        rows[k].style.setProperty("--wipe", t.toFixed(4));
        rows[k - 1].style.setProperty("--out", t.toFixed(4));
      }
      rows[n - 1].style.setProperty("--out", 0);
    }
    function onScroll() { if (on && !raf) raf = requestAnimationFrame(update); }
    var rt = 0;
    function onResize() {
      if (window.innerWidth === vw && Math.abs(window.innerHeight - vh) < 160) { onScroll(); return; }   // phone toolbars showing or hiding
      clearTimeout(rt); rt = setTimeout(layout, 120);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    if (reduce && reduce.addEventListener) reduce.addEventListener("change", layout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    window.addEventListener("load", layout);
    layout();
  }

  function boot() { [].forEach.call(document.querySelectorAll("[data-riven-slides]"), init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
