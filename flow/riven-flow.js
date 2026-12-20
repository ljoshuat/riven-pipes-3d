/* Riven "The Assembly" scroll sequence.
   Finds [data-riven-flow], pins its .assembly-stage and scrubs a pre-rendered frame sequence as the
   visitor scrolls. Callouts are ordinary elements in the page ([data-from] / [data-to], 0-1 of the
   scroll); this script only switches them on and off. Frames load from the folder this file sits in
   (d/ for desktop, m/ for phones) unless data-base says otherwise. */
(function () {
  "use strict";
  var me = document.currentScript && document.currentScript.src || "";
  var HERE = me ? me.replace(/[^\/]*$/, "") : "";
  var SETS = {
    d: { dir: "d/", w: 1600, h: 1164, attr: "data-frames", def: 307 },
    m: { dir: "m/", w: 720, h: 900, attr: "data-frames-mobile", def: 154 }
  };
  /* Where the visible band sits in the tall desktop frame (0 = top, 1 = bottom), by frame number,
     so the valve keeps its base and the sensor keeps its head on short, wide screens. */
  var ANCHOR = [[0, 0.55], [117, 0.55], [150, 0.45], [166, 0.45], [182, 0.7], [229, 0.7], [247, 0.475], [306, 0.475]];
  var MIN_VISIBLE = 0.72;   // never show less than this share of the frame's height

  function lerpKeys(keys, x) {
    if (x <= keys[0][0]) return keys[0][1];
    for (var i = 1; i < keys.length; i++) {
      if (x <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i], t = (x - a[0]) / (b[0] - a[0] || 1);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return keys[keys.length - 1][1];
  }
  function pad3(n) { return (n < 10 ? "00" : n < 100 ? "0" : "") + n; }

  function init(root) {
    if (root.__rivenFlow) return;
    root.__rivenFlow = true;
    var stage = root.querySelector(".assembly-stage") || root;
    var inBuilder = /[?&]bricks=run\b/.test(location.search) || document.documentElement.classList.contains("bricks-is-builder");
    var mq = window.matchMedia("(max-width: 767px)");
    var mobile = mq.matches, side = false, gen = 0;
    var set = mobile ? SETS.m : SETS.d;
    var count = parseInt(root.getAttribute(set.attr), 10) || set.def;
    var base = (root.getAttribute("data-base") || HERE) + set.dir;
    var holder = root.querySelector(".assembly-frame") || stage;
    var canvas = document.createElement("canvas");
    canvas.className = "assembly-canvas"; canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    holder.insertBefore(canvas, holder.firstChild);
    var ctx = canvas.getContext("2d", { alpha: false });
    var callouts = [].slice.call(root.querySelectorAll("[data-from]")).map(function (el) {
      return { el: el, from: parseFloat(el.getAttribute("data-from")), to: parseFloat(el.getAttribute("data-to")) };
    });
    // Callout pointers: a thin line from each callout to its part and/or a small ring on the part, following the part
    // frame by frame. Part positions (shares of the rendered frame, exported from Blender) come from data-anchors; without
    // it the callouts keep their CSS layout and no pointers are drawn. data-pointer picks "line", "dot" or "line dot".
    var POINTER = (root.getAttribute("data-pointer") || "line dot").split(" ");
    var useLine = POINTER.indexOf("line") > -1, useDot = POINTER.indexOf("dot") > -1;
    var anchors = null, mcrop = null, D = null, hx = 0, hy = 0, sc = 1, NS = "http://www.w3.org/2000/svg";
    var MCROP = [401 / 1920, 1117 / 1920];   // the phone frames are this horizontal slice of the full frame
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "assembly-pointers"); svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none";
    stage.insertBefore(svg, holder.nextSibling);
    callouts.forEach(function (c) {
      c.key = c.el.getAttribute("data-callout");
      var g = document.createElementNS(NS, "g"); g.style.cssText = "opacity:0;transition:opacity 0.4s ease";
      var ln = document.createElementNS(NS, "line"); ln.setAttribute("pathLength", "1");
      ln.style.cssText = "stroke:#fff;stroke-width:1;stroke-opacity:0.85;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset 0.7s cubic-bezier(0.22,1,0.36,1) 0.15s";
      var ln0 = document.createElementNS(NS, "line"); ln0.setAttribute("pathLength", "1");   // side layout: level run from the label to the edge of the text column
      ln0.style.cssText = "display:none;stroke:#fff;stroke-width:1;stroke-opacity:0.85;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset 0.35s cubic-bezier(0.22,1,0.36,1)";
      var ring = document.createElementNS(NS, "circle"); ring.setAttribute("r", "5"); ring.style.cssText = "fill:none;stroke:#fff;stroke-width:1";
      var dot = document.createElementNS(NS, "circle"); dot.setAttribute("r", "1.75"); dot.style.cssText = "fill:#fff";
      if (useLine) { g.appendChild(ln0); g.appendChild(ln); }
      if (useDot) { g.appendChild(ring); g.appendChild(dot); }
      svg.appendChild(g);
      c.g = g; c.ln = ln; c.ln0 = ln0; c.ring = ring; c.dot = dot; c.placed = false; c.shown = false;
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { callouts.forEach(function (c) { c.placed = false; }); tick(); });
    var aurl = root.getAttribute("data-anchors");
    if (aurl && window.fetch) {
      fetch(aurl).then(function (r) { return r.json(); }).then(function (j) {
        anchors = j.callouts || null; mcrop = j.mcrop || null; callouts.forEach(function (c) { c.placed = false; }); dirty = true; tick();
      }).catch(function () {});
    }
    var imgs = new Array(count), state = new Array(count), loaded = 0, started = false;
    var want = 0, shown = -1, cw = 0, ch = 0, dirty = true, raf = 0;

    function url(i) { return base + "f_" + pad3(i) + ".webp"; }
    function fetchFrame(i, done) {
      if (state[i]) { if (done) done(); return; }
      state[i] = 1;
      var im = new Image(), g0 = gen; im.decoding = "async";
      im.onload = function () { if (g0 !== gen) { if (done) done(); return; } state[i] = 2; imgs[i] = im; loaded++; if (shown !== want) { dirty = true; tick(); } if (done) done(); };
      im.onerror = function () { if (g0 === gen) state[i] = 3; if (done) done(); };
      im.src = url(i);
    }
    function loadAll() {
      if (started) return; started = true;
      // every 8th frame first so scrubbing has something close by, then fill in around where the visitor is
      var order = [], i;
      for (i = 0; i < count; i += 8) order.push(i);
      for (var step = 4; step >= 1; step = step >> 1) for (i = step; i < count; i += step * 2) order.push(i);
      var next = 0, live = 0, MAX = 6;
      function pump() {
        while (live < MAX && next < order.length) {
          var k = order[next++];
          if (state[k]) continue;
          live++; fetchFrame(k, function () { live--; pump(); });
        }
      }
      pump();
    }
    function nearest(i) {
      if (state[i] === 2) return i;
      for (var d = 1; d < count; d++) {
        if (i - d >= 0 && state[i - d] === 2) return i - d;
        if (i + d < count && state[i + d] === 2) return i + d;
      }
      return -1;
    }
    // Desktop: the frame is drawn at this share of the stage width (data-scale on the container overrides it),
    // kept clear of the fixed site header (--header-height), with its edges faded into the black.
    // The first share of the scroll (data-hold) stays on the opening frame, so the plain metal pipe can be read before the x-ray.
    // Callout windows (data-from / data-to) are shares of the frame sequence, so they keep pointing at the same frames.
    var HOLD = Math.min(Math.max(parseFloat(root.getAttribute("data-hold")) || 0, 0), 0.5);
    // No callout shows until the stage has pinned and settled (a quarter of the way into the hold), so the first one lands too.
    var PIN_IN = HOLD * 0.25, rawU = -1;
    var SHRINK = Math.min(Math.max(parseFloat(root.getAttribute("data-scale")) || 0.76, 0.3), 1);
    // ...and the picture is enlarged inside that window by this much (data-punch), cropping the frame's outer edges
    var PUNCH = Math.min(Math.max(parseFloat(root.getAttribute("data-punch")) || 1.15, 1), 1.6);
    var SIDE_H = 600, SIDE_COL = 0.38;   // side layout below this stage height; share of the width the text column takes
    var probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:absolute;left:0;top:0;width:0;visibility:hidden;pointer-events:none;height:var(--header-height,0px)";
    holder.appendChild(probe);
    var topPx = 0;
    function resize() {
      var r = holder.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      var t = mobile ? 0 : Math.round(probe.offsetHeight * dpr);
      // Short, wide screens (a phone turned sideways): the text takes a column on the left and the picture the rest.
      var sd = !mobile && r.height < SIDE_H && r.width > r.height * 1.45;
      if (sd !== side) { side = sd; root.classList.toggle("is-side", side); dirty = true; }
      if (w !== cw || h !== ch || t !== topPx) { cw = canvas.width = w; ch = canvas.height = h; topPx = t; dirty = true; }
      var sr = stage.getBoundingClientRect();
      hx = r.left - sr.left; hy = r.top - sr.top; sc = r.width / w;
      callouts.forEach(function (c) { c.placed = false; });
    }
    function edge(x0, y0, x1, y1, rx, ry, rw, rh) {   // black at (x0, y0) fading to clear at (x1, y1)
      var g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, "#000"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(rx, ry, rw, rh);
    }
    function draw(i) {
      var im = imgs[i]; if (!im) return;
      var fw = set.w, fh = set.h, top = Math.min(topPx, ch * 0.2), avail = ch - top;
      var lx = side ? Math.round(cw * SIDE_COL) : 0, room = side ? cw - lx - Math.round(cw * 0.02) : cw;
      var scale = room / fw * (mobile || side ? 1 : SHRINK), dw = fw * scale, dh = fh * scale, x, y;
      if (dh > avail) {   // taller than the room: crop top and bottom around the part of the frame that matters
        var vis = avail / dh;
        if (vis < MIN_VISIBLE) { scale = avail / (MIN_VISIBLE * fh); dw = fw * scale; dh = fh * scale; vis = MIN_VISIBLE; }
        var a = mobile ? 0.5 : lerpKeys(ANCHOR, i * (SETS.d.def - 1) / (count - 1));
        y = top - Math.min(Math.max(a - vis / 2, 0), 1 - vis) * dh;
      } else {
        y = top + (avail - dh) / 2;
      }
      x = lx + (room - dw) / 2;
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cw, ch);
      if (mobile || PUNCH === 1) { ctx.drawImage(im, x, y, dw, dh); }
      else {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, dw, dh); ctx.clip();
        ctx.drawImage(im, x - dw * (PUNCH - 1) / 2, y - dh * (PUNCH - 1) / 2, dw * PUNCH, dh * PUNCH);
        ctx.restore();
      }
      var y0 = Math.max(y, top), y1 = Math.min(y + dh, ch);
      var k = (mobile || PUNCH === 1) ? 1 : PUNCH;
      D = { ix: x - dw * (k - 1) / 2, iy: y - dh * (k - 1) / 2, iw: dw * k, ih: dh * k, x0: x, y0: y0, x1: x + dw, y1: y1 };
      if (y0 > 0) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cw, y0); }   // nothing under the header
      if (x > 0.5) {
        var fs = dw * 0.13;
        edge(x, 0, x + fs, 0, x - 1, 0, fs + 1, ch);
        edge(x + dw, 0, x + dw - fs, 0, x + dw - fs, 0, fs + 1, ch);
      }
      if (!mobile) {
        var fv = Math.min(dh * 0.07, (y1 - y0) * 0.2);
        edge(0, y0, 0, y0 + fv, 0, y0 - 1, cw, fv + 1);
        edge(0, y1, 0, y1 - fv, 0, y1 - fv, cw, fv + 1);
      }
    }
    function progress() {
      var r = root.getBoundingClientRect(), vh = window.innerHeight || 1, span = r.height - vh;
      if (span <= 0) return 0;
      rawU = -r.top / span;
      return Math.min(Math.max(rawU, 0), 1);
    }
    function partAt(c, i) {
      var a = anchors && anchors[c.key]; if (!a) return null;
      var P = (mobile && a.mpts) || a.pts;   // a callout can have its own point for the narrower phone frame
      for (var d = 0; d < 4; d++) {
        if (P[i - d]) return P[i - d];
        if (P[i + d]) return P[i + d];
      }
      return null;
    }
    function toStage(u, i) {   // share of the rendered frame -> CSS pixels in the stage
      var m0 = mcrop && i != null && i < mcrop.length ? mcrop[i] : MCROP[0];   // the phone slice sits further left through the opening
      var ux = mobile ? (u[0] - m0) / MCROP[1] : u[0];
      return [hx + (D.ix + ux * D.iw) * sc, hy + (D.iy + u[1] * D.ih) * sc];
    }
    function place(c, a) {   // fix the text near its part (from the callout key frame); only the pointer follows the part
      var K = a.pts[a.key]; if (!K) return;
      K = toStage(K);
      var el = c.el, lab = el.firstElementChild || el, sw = stage.clientWidth, sh = stage.clientHeight, m = 24, head = topPx * sc;
      var left, top, st = a.start || ["label", 0, 0.5, -14, 0];
      if (side) {   // a column to the left of the picture, centred on it; the line runs from the end of the label
        el.style.left = ""; el.style.width = "";
        var gut = el.offsetLeft || m, colW = Math.max(hx + D.x0 * sc - 20 - gut, 160);
        el.style.width = colW + "px";
        var hs = el.offsetHeight, mid = hy + (D.y0 + D.y1) / 2 * sc;
        left = gut;
        top = Math.min(Math.max(mid - hs / 2, head + m / 2), sh - hs - m / 2);
        st = null;
        var ly = top + lab.offsetTop + lab.offsetHeight / 2;
        c.lstart = [left + lab.offsetLeft + lab.offsetWidth + 10, ly];   // the line leaves the end of the label...
        c.start = [left + colW + 14, ly];   // ...runs level past the text, then angles to the part
      } else {
        c.lstart = null;
        el.style.width = "";
        var w = Math.max(el.offsetWidth, lab.scrollWidth, lab.offsetWidth), h = el.offsetHeight;
        left = Math.min(Math.max(K[0] + a.off[0] * D.iw * sc, m), sw - w - m);
        top = Math.min(Math.max(K[1] + a.off[1] * D.iw * sc, head + m), sh - h - m);
      }
      el.style.left = left + "px"; el.style.top = top + "px"; el.style.right = "auto"; el.style.bottom = "auto";
      if (st) {
        var r = st[0] === "block" ? el : lab;
        var ox = r === el ? 0 : r.offsetLeft, oy = r === el ? 0 : r.offsetTop;
        c.start = [left + ox + st[1] * r.offsetWidth + st[3], top + oy + st[2] * r.offsetHeight + st[4]];
      }
      c.ln0.style.display = c.lstart ? "" : "none";
      if (c.lstart) { c.ln0.setAttribute("x1", c.lstart[0]); c.ln0.setAttribute("y1", c.lstart[1]); c.ln0.setAttribute("x2", c.start[0]); c.ln0.setAttribute("y2", c.start[1]); }
      c.placed = true;
    }
    function pointers(i) {
      if (!D || !anchors) return;
      for (var n = 0; n < callouts.length; n++) {
        var c = callouts[n], a = anchors[c.key], show = false;
        if (a && c.on) {
          if (!mobile && !c.placed) place(c, a);
          var q = partAt(c, i);
          if (q) {
            var P = toStage(q, i), g = 8;
            show = P[0] >= hx + D.x0 * sc + g && P[0] <= hx + D.x1 * sc - g && P[1] >= hy + D.y0 * sc + g && P[1] <= hy + D.y1 * sc - g;
            c.ring.setAttribute("cx", P[0]); c.ring.setAttribute("cy", P[1]); c.dot.setAttribute("cx", P[0]); c.dot.setAttribute("cy", P[1]);
            if (useLine && mobile) {   // phones: the text sits under the picture, so the line rises from just above the label
              var lab = c.el.firstElementChild || c.el, lr = lab.getBoundingClientRect(), sr = stage.getBoundingClientRect();
              var lx = lr.left - sr.left, lw = Math.min(lab.scrollWidth || lr.width, lr.width);
              c.start = [Math.min(Math.max(P[0], lx + 6), lx + lw - 6), lr.top - sr.top - 10];
            }
            if (useLine && c.start) {
              var dx = P[0] - c.start[0], dy = P[1] - c.start[1], L = Math.sqrt(dx * dx + dy * dy) || 1, gap = useDot ? 8 : 2;
              c.ln.setAttribute("x1", c.start[0]); c.ln.setAttribute("y1", c.start[1]);
              c.ln.setAttribute("x2", P[0] - dx / L * gap); c.ln.setAttribute("y2", P[1] - dy / L * gap);
            }
          }
        }
        if (show !== c.shown) { c.shown = show; c.g.style.opacity = show ? 1 : 0; c.ln.style.strokeDashoffset = show ? 0 : 1; c.ln0.style.strokeDashoffset = show ? 0 : 1; }
      }
    }
    function frame() {
      raf = 0;
      var raw = inBuilder ? 0 : progress();
      var p = raw <= HOLD ? 0 : (raw - HOLD) / (1 - HOLD);   // progress through the frames, after the opening hold
      want = Math.round(p * (count - 1));
      var i = nearest(want);
      if (i >= 0 && (i !== shown || dirty)) { draw(i); shown = i; dirty = false; }
      for (var c = 0; c < callouts.length; c++) {
        var on = p >= callouts[c].from && p <= callouts[c].to && rawU >= PIN_IN;
        if (on !== callouts[c].on) { callouts[c].on = on; callouts[c].el.classList.toggle("is-active", on); }
      }
      pointers(mobile ? Math.min(Math.round(want * (SETS.d.def - 1) / Math.max(count - 1, 1)), SETS.d.def - 1) : want);
      root.style.setProperty("--flow-p", raw.toFixed(4));
    }
    function tick() { if (!raf) raf = requestAnimationFrame(frame); }

    function switchSet() {   // the phone breakpoint changed (a phone turned): swap to the other frame set and layout
      if (mq.matches === mobile) return;
      mobile = mq.matches; set = mobile ? SETS.m : SETS.d;
      count = parseInt(root.getAttribute(set.attr), 10) || set.def;
      base = (root.getAttribute("data-base") || HERE) + set.dir;
      gen++; imgs = new Array(count); state = new Array(count); loaded = 0; shown = -1; want = 0; dirty = true;
      var was = started; started = false;
      if (mobile && side) { side = false; root.classList.remove("is-side"); }
      callouts.forEach(function (c) { c.placed = false; c.start = null; c.lstart = null; c.ln0.style.display = "none"; c.el.style.left = c.el.style.top = c.el.style.right = c.el.style.bottom = c.el.style.width = ""; });
      root.rivenFlow.count = count; root.rivenFlow.set = mobile ? "m" : "d";
      resize(); fetchFrame(0, function () { dirty = true; tick(); });
      if (was) loadAll();
      tick();
    }
    if (mq.addEventListener) mq.addEventListener("change", switchSet); else if (mq.addListener) mq.addListener(switchSet);

    root.classList.add("is-ready");
    resize();
    fetchFrame(0, function () { dirty = true; tick(); });
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { loadAll(); io.disconnect(); } }, { rootMargin: "150% 0px" });
      io.observe(root);
    } else loadAll();
    window.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", function () { resize(); tick(); });
    if ("ResizeObserver" in window) new ResizeObserver(function () { resize(); tick(); }).observe(holder);
    tick();
    root.rivenFlow = { loaded: function () { return loaded; }, count: count, set: mobile ? "m" : "d" };
  }

  function boot() { [].forEach.call(document.querySelectorAll("[data-riven-flow]"), init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
