/**
 * The dashboard page: one self-contained HTML document (styles and script inline,
 * no external requests). It holds no data; the script asks for the admin token,
 * keeps it in this browser's localStorage, and reads /v1/dashboard and
 * /v1/dashboard/{section} with it. Five tabs, chosen by the URL hash.
 * __NONCE__ is replaced per response and matched by the Content-Security-Policy.
 *
 * Keep this file free of backticks and dollar-brace sequences: it is a String.raw literal.
 */
export const PAGE_HTML = String.raw`<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Garmin dashboard</title>
<style nonce="__NONCE__">
.viz-root {
  color-scheme: light;
  --surface-0: #f9f9f9;
  --surface-1: #ffffff;
  --border: rgba(11,11,11,0.10);
  --grid: #e7e7e7;
  --baseline: #c2c2c2;
  --text-primary: #191919;
  --text-secondary: #666666;
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600;
  --s5: #ee7fac; --s6: #008a17; --s7: #6a4ce2; --s8: #ec4647;
  --band: rgba(37,125,224,0.12);
  --good: #006c10; --warn: #8a5a00; --bad: #b3261e;
}
@media (prefers-color-scheme: dark) {
  .viz-root {
    color-scheme: dark;
    --surface-0: #0b0b0b;
    --surface-1: #191919;
    --border: rgba(255,255,255,0.10);
    --grid: #303030;
    --baseline: #474747;
    --text-primary: #efefef;
    --text-secondary: #9c9c9c;
    --s1: #338ced; --s2: #e76624; --s3: #00a888; --s4: #d28e05;
    --s5: #e24d8b; --s6: #0aac23; --s7: #9887ef; --s8: #eb6263;
    --band: rgba(51,140,237,0.18);
    --good: #53c556; --warn: #fbb315; --bad: #eb6263;
  }
}
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.viz-root { background: var(--surface-0); color: var(--text-primary); min-height: 100vh; }
header { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 16px 20px 8px; max-width: 1240px; margin: 0 auto; }
h1 { font-size: 18px; margin: 0; }
.muted { color: var(--text-secondary); }
.controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
button, input { font: inherit; color: inherit; }
button { background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; cursor: pointer; }
button[aria-pressed="true"] { border-color: var(--s1); color: var(--s1); font-weight: 600; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--s1); outline-offset: 2px; }
nav.tabs { display: flex; gap: 4px; overflow-x: auto; padding: 0 20px; max-width: 1240px; margin: 0 auto 12px; border-bottom: 1px solid var(--border); }
nav.tabs button { border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; padding: 10px 12px; white-space: nowrap; color: var(--text-secondary); }
nav.tabs button[aria-selected="true"] { color: var(--text-primary); border-bottom-color: var(--s1); font-weight: 600; }
main { padding: 0 20px 32px; display: grid; gap: 16px; max-width: 1240px; margin: 0 auto; }
.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; min-width: 0; }
.tile .label { font-size: 12px; color: var(--text-secondary); }
.tile .value { font-size: 26px; font-weight: 650; margin-top: 2px; }
.tile .sub { font-size: 12px; color: var(--text-secondary); }
.grid2 { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); }
.grid3 { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
@media (max-width: 520px) { .grid2, .grid3 { grid-template-columns: 1fr; } }
.card h2 { font-size: 14px; margin: 0; }
.card .note { font-size: 12px; color: var(--text-secondary); margin: 2px 0 6px; }
.card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 6px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--text-secondary); margin-bottom: 4px; }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; vertical-align: -1px; margin-right: 5px; }
.legend i.ln { height: 3px; width: 14px; vertical-align: middle; }
.chart { position: relative; }
.chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.axis text { fill: var(--text-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.gridline { stroke: var(--grid); stroke-width: 1; }
.baseline { stroke: var(--baseline); stroke-width: 1; }
.endlabel { fill: var(--text-primary); font-size: 11px; }
.tip { position: absolute; pointer-events: none; background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; font-size: 12px; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,.14); display: none; z-index: 2; }
.tip .b { font-weight: 600; }
.tip i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
.linkbtn { background: none; border: none; padding: 0; color: var(--text-secondary); text-decoration: underline; font-size: 12px; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); font-size: 13px; white-space: nowrap; }
th { color: var(--text-secondary); font-weight: 500; }
td.num, th.num { text-align: right; }
.status { font-size: 12px; font-weight: 600; }
.status.good { color: var(--good); } .status.warn { color: var(--warn); } .status.bad { color: var(--bad); }
.empty { color: var(--text-secondary); font-size: 13px; padding: 24px 0; text-align: center; }
.hbar { display: grid; grid-template-columns: minmax(110px, 38%) 1fr auto; gap: 6px 10px; align-items: center; font-size: 13px; }
.hbar .track { height: 10px; }
.hbar .fill { height: 10px; border-radius: 0 4px 4px 0; background: var(--s1); }
#login { max-width: 420px; margin: 12vh auto; }
#login form { display: grid; gap: 10px; }
#login input { padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-0); }
.err { color: var(--bad); font-size: 13px; min-height: 1em; }
[hidden] { display: none !important; }
</style>
</head>
<body class="viz-root">
<section id="login" class="card" hidden>
  <h1>Garmin dashboard</h1>
  <p class="muted">Nhập ADMIN_TOKEN của Worker. Token chỉ lưu trong trình duyệt này.</p>
  <form id="login-form">
    <input id="token" type="password" autocomplete="current-password" placeholder="ADMIN_TOKEN" required>
    <button type="submit">Mở dashboard</button>
    <div class="err" id="login-err"></div>
  </form>
</section>

<div id="app" hidden>
  <header>
    <div>
      <h1>Garmin dashboard</h1>
      <div class="muted" id="sync-line"></div>
    </div>
    <div class="controls" role="group" aria-label="Khoảng thời gian">
      <button data-days="30" aria-pressed="false">30 ngày</button>
      <button data-days="90" aria-pressed="true">90 ngày</button>
      <button data-days="180" aria-pressed="false">180 ngày</button>
      <button data-days="365" aria-pressed="false">1 năm</button>
      <button id="logout" title="Xóa token khỏi trình duyệt này">Đăng xuất</button>
    </div>
  </header>
  <nav class="tabs" role="tablist" aria-label="Trang">
    <button role="tab" data-tab="overview">Tổng quan</button>
    <button role="tab" data-tab="activities">Hoạt động</button>
    <button role="tab" data-tab="recovery">Ngủ và phục hồi</button>
    <button role="tab" data-tab="daily">Hằng ngày</button>
    <button role="tab" data-tab="body">Cơ thể</button>
  </nav>
  <main id="view" role="tabpanel"></main>
</div>

<script nonce="__NONCE__">
(function () {
  "use strict";
  var KEY = "garmin-dashboard-token";
  var TABS = { overview: "/v1/dashboard", activities: "/v1/dashboard/activities", recovery: "/v1/dashboard/recovery", daily: "/v1/dashboard/daily", body: "/v1/dashboard/body" };
  var state = { days: 90, tab: "overview", seq: 0 };
  var el = function (id) { return document.getElementById(id); };

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return node;
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  function s(tag, attrs) {
    var node = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmt(n, d) { return isNum(n) ? Number(n).toLocaleString("vi-VN", { maximumFractionDigits: d === undefined ? 1 : d }) : "–"; }
  function shortDate(iso) { if (!iso) return "–"; var p = iso.slice(0, 10).split("-"); return p[2] + "/" + p[1]; }
  function longDate(iso) { if (!iso) return "–"; var p = iso.slice(0, 10).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  function hm(sec) { if (!isNum(sec)) return "–"; var m = Math.round(sec / 60); return Math.floor(m / 60) + "g" + String(m % 60).padStart(2, "0"); }
  function mmss(sec) { if (!isNum(sec)) return "–"; var r = Math.round(sec), hh = Math.floor(r / 3600), mm = Math.floor((r % 3600) / 60), ss = r % 60; return (hh ? hh + ":" + String(mm).padStart(2, "0") : mm) + ":" + String(ss).padStart(2, "0"); }
  function clockH(hrs) { if (!isNum(hrs)) return "–"; var m = Math.round(hrs * 60) % 1440; if (m < 0) m += 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
  function avg(arr) { var v = arr.filter(isNum); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  function last(arr, f) { for (var i = arr.length - 1; i >= 0; i--) if (isNum(f(arr[i]))) return arr[i]; return null; }
  function color(i) { return css("--s" + i); }
  function css(name) { return getComputedStyle(document.body).getPropertyValue(name).trim(); }

  function niceStep(span) { if (!(span > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(span))), n = span / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
  function domain(values, o) {
    var v = values.filter(isNum);
    var lo = o.yMin !== undefined ? o.yMin : (v.length ? Math.min.apply(null, v) : 0);
    var hi = o.yMax !== undefined ? o.yMax : (v.length ? Math.max.apply(null, v) : 1);
    if (o.zero !== false && o.yMin === undefined) lo = Math.min(0, lo);
    if (hi <= lo) hi = lo + 1;
    var step = o.yStep || niceStep((hi - lo) / 4);
    if (o.yMin === undefined) lo = Math.floor(lo / step) * step;
    if (o.yMax === undefined) hi = Math.ceil(hi / step) * step;
    return { lo: lo, hi: hi, step: step };
  }

  function showTip(tip, box, x, y, lines) {
    tip.textContent = "";
    lines.forEach(function (l, i) {
      if (l && typeof l === "object") { var sw = h("i"); sw.style.background = l.color; tip.appendChild(h("div", null, [sw, l.text])); }
      else tip.appendChild(h("div", { text: l, class: i === 0 ? "b" : "" }));
    });
    tip.style.display = "block";
    var bw = box.clientWidth, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(bw - tw, x - tw / 2)) + "px";
    tip.style.top = Math.max(-8, y - tip.offsetHeight - 10) + "px";
  }

  /*
   * One chart: bars (stacked when several series) or lines, over shared x labels.
   * o = { kind: "bar"|"line", labels: [..], series: [{name, short, color, values}], tipAt(i) -> lines,
   *       yFmt(v), yMin, yMax, zero, band: {lo: [..], hi: [..]}, wide, refLine: {value, label} }
   */
  function plot(box, tip, o) {
    var W = o.wide ? 1100 : o.small ? 380 : 560, H = o.wide ? 240 : o.small ? 190 : 220, PAD = { l: 44, r: o.kind === "line" && o.series.length > 1 ? 58 : 12, t: 12, b: 24 };
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.title || "" });
    var iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, n = o.labels.length;
    var all = [];
    if (o.kind === "bar") {
      for (var i = 0; i < n; i++) { var t = 0; o.series.forEach(function (se) { t += isNum(se.values[i]) ? se.values[i] : 0; }); all.push(t); }
    } else o.series.forEach(function (se) { all = all.concat(se.values); });
    if (o.band) all = all.concat(o.band.lo, o.band.hi);
    if (o.refLine) all.push(o.refLine.value);
    var d = domain(all, o), yFmt = o.yFmt || function (v) { return fmt(v, d.step < 1 ? 1 : 0); };
    var yAt = function (v) { return PAD.t + ih - ((v - d.lo) / (d.hi - d.lo)) * ih; };
    var slot = iw / Math.max(1, n);
    var xAt = o.kind === "bar" ? function (i) { return PAD.l + slot * i + slot / 2; } : function (i) { return PAD.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1)); };
    var g = s("g", { class: "axis" });
    for (var v = d.lo; v <= d.hi + d.step / 2; v += d.step) {
      var y = yAt(v);
      g.appendChild(s("line", { class: Math.abs(v - d.lo) < 1e-9 ? "baseline" : "gridline", x1: PAD.l, x2: W - PAD.r, y1: y, y2: y }));
      var tt = s("text", { x: PAD.l - 6, y: y + 4, "text-anchor": "end" }); tt.textContent = yFmt(v); g.appendChild(tt);
    }
    var maxLabels = o.wide ? 12 : o.small ? 5 : 7, stepL = Math.max(1, Math.ceil(n / maxLabels));
    for (var k = 0; k < n; k += stepL) { var tx = s("text", { x: xAt(k), y: H - 6, "text-anchor": "middle" }); tx.textContent = o.labels[k]; g.appendChild(tx); }
    svg.appendChild(g);
    if (o.band) {
      var top = "", bot = "", pen = false, segs = [];
      for (var b = 0; b < n; b++) {
        if (isNum(o.band.lo[b]) && isNum(o.band.hi[b])) { segs.push(b); }
        else if (segs.length) { drawBand(segs); segs = []; }
      }
      if (segs.length) drawBand(segs);
    }
    function drawBand(idx) {
      var p = "M" + idx.map(function (i) { return xAt(i).toFixed(1) + "," + yAt(o.band.hi[i]).toFixed(1); }).join("L");
      p += "L" + idx.slice().reverse().map(function (i) { return xAt(i).toFixed(1) + "," + yAt(o.band.lo[i]).toFixed(1); }).join("L") + "Z";
      svg.appendChild(s("path", { d: p, fill: css("--band") }));
    }
    var refLabel = null;
    if (o.refLine) {
      var ry = yAt(o.refLine.value);
      svg.appendChild(s("line", { x1: PAD.l, x2: W - PAD.r, y1: ry, y2: ry, stroke: css("--text-secondary"), "stroke-dasharray": "4 4", "stroke-width": 1 }));
      var rl = s("text", { x: W - PAD.r - 2, y: ry - 5, "text-anchor": "end", class: "endlabel", stroke: css("--surface-1"), "stroke-width": 4, "paint-order": "stroke", "stroke-linejoin": "round" }); rl.textContent = o.refLine.label;
      refLabel = rl;
    }
    var surface = css("--surface-1"), topY = [];
    if (o.kind === "bar") {
      var bw = Math.max(2, Math.min(26, slot - 3));
      for (var i2 = 0; i2 < n; i2++) {
        var base = d.lo < 0 ? 0 : d.lo, acc = base, lastSeg = -1;
        o.series.forEach(function (se, si) { if (isNum(se.values[i2]) && se.values[i2] > 0) lastSeg = si; });
        o.series.forEach(function (se, si) {
          var val = se.values[i2];
          if (!isNum(val) || val <= 0) return;
          var y0 = yAt(acc), y1 = yAt(acc + val), x = xAt(i2) - bw / 2, hgt = y0 - y1;
          if (hgt <= 0) { acc += val; return; }
          var r = si === lastSeg ? Math.min(4, bw / 2, hgt) : 0;
          var p = "M" + x + "," + y0 + "V" + (y1 + r) + (r ? "Q" + x + "," + y1 + " " + (x + r) + "," + y1 : "") + "H" + (x + bw - r) + (r ? "Q" + (x + bw) + "," + y1 + " " + (x + bw) + "," + (y1 + r) : "") + "V" + y0 + "Z";
          var path = s("path", { d: p, fill: se.color });
          if (o.series.length > 1) { path.setAttribute("stroke", surface); path.setAttribute("stroke-width", 1); }
          svg.appendChild(path);
          acc += val;
        });
        topY.push(yAt(acc));
      }
    } else {
      var ends = [];
      o.series.forEach(function (se) {
        var dd = "", penOn = false, lastP = null, count = 0;
        se.values.forEach(function (val, i3) {
          if (!isNum(val)) { penOn = false; return; }
          dd += (penOn ? "L" : "M") + xAt(i3).toFixed(1) + "," + yAt(val).toFixed(1); penOn = true; lastP = { x: xAt(i3), y: yAt(val) }; count++;
        });
        svg.appendChild(s("path", { d: dd, fill: "none", stroke: se.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
        if (count < 25 || se.dots) se.values.forEach(function (val, i3) {
          if (isNum(val)) { var c = s("circle", { cx: xAt(i3), cy: yAt(val), r: 2.5, fill: se.color }); svg.appendChild(c); }
        });
        if (lastP) ends.push({ p: lastP, se: se });
      });
      if (o.series.length > 1) {
        ends.sort(function (a, b2) { return a.p.y - b2.p.y; });
        for (var j = 1; j < ends.length; j++) if (ends[j].p.y - ends[j - 1].p.y < 13) ends[j].p = { x: ends[j].p.x, y: ends[j - 1].p.y + 13 };
        ends.forEach(function (lp) { var te = s("text", { x: W - PAD.r + 6, y: lp.p.y + 4, class: "endlabel" }); te.textContent = lp.se.short || lp.se.name; svg.appendChild(te); });
      }
    }
    if (refLabel) svg.appendChild(refLabel);
    var cross = s("line", { y1: PAD.t, y2: PAD.t + ih, stroke: css("--text-secondary"), "stroke-opacity": 0.5, visibility: "hidden" });
    svg.appendChild(cross);
    var dots = o.kind === "line" ? o.series.map(function (se) { var c = s("circle", { r: 4, fill: se.color, stroke: surface, "stroke-width": 2, visibility: "hidden" }); svg.appendChild(c); return c; }) : [];
    var hit = s("rect", { x: PAD.l, y: 0, width: iw, height: PAD.t + ih, fill: "transparent" });
    function at(ev) {
      var rect = svg.getBoundingClientRect(), kk = rect.width / W, x = (ev.clientX - rect.left) / kk;
      var i = o.kind === "bar" ? Math.floor((x - PAD.l) / slot) : (n <= 1 ? 0 : Math.round(((x - PAD.l) / iw) * (n - 1)));
      i = Math.max(0, Math.min(n - 1, i));
      var ty = PAD.t + ih;
      if (o.kind === "line") {
        cross.setAttribute("x1", xAt(i)); cross.setAttribute("x2", xAt(i)); cross.setAttribute("visibility", "visible");
        o.series.forEach(function (se, si) {
          var val = se.values[i];
          if (!isNum(val)) { dots[si].setAttribute("visibility", "hidden"); return; }
          dots[si].setAttribute("cx", xAt(i)); dots[si].setAttribute("cy", yAt(val)); dots[si].setAttribute("visibility", "visible");
          ty = Math.min(ty, yAt(val));
        });
      } else ty = Math.min(topY[i], PAD.t + ih - 4);
      showTip(tip, box, xAt(i) * kk, ty * kk, o.tipAt(i));
    }
    hit.addEventListener("mousemove", at);
    hit.addEventListener("click", at);
    hit.addEventListener("mouseleave", function () { tip.style.display = "none"; cross.setAttribute("visibility", "hidden"); dots.forEach(function (dt) { dt.setAttribute("visibility", "hidden"); }); });
    svg.appendChild(hit);
    box.appendChild(svg);
  }

  /*
   * A chart card: title, optional note and legend, the chart, and a table view of the same numbers.
   * c = { title, note, legend: [{name, color, line}], wide, plot: {...}, head: [..], rows: [[..]] }
   */
  function chartCard(c) {
    var card = h("section", { class: "card" });
    var tableBtn = h("button", { class: "linkbtn", type: "button", text: "Xem bảng" });
    card.appendChild(h("div", { class: "card-head" }, [h("h2", { text: c.title }), c.rows ? tableBtn : null]));
    if (c.note) card.appendChild(h("div", { class: "note", text: c.note }));
    if (!c.plot || !c.plot.labels.length || !c.plot.series.some(function (se) { return se.values.some(isNum); })) {
      card.appendChild(h("div", { class: "empty", text: c.empty || "Chưa có dữ liệu trong khoảng này." }));
      return card;
    }
    if (c.legend && c.legend.length > 1) {
      card.appendChild(h("div", { class: "legend" }, c.legend.map(function (l) {
        var sw = h("i", { class: l.line ? "ln" : "" }); sw.style.background = l.color;
        return h("span", null, [sw, l.name]);
      })));
    }
    var box = h("div", { class: "chart" }), tip = h("div", { class: "tip", role: "status" });
    box.appendChild(tip);
    card.appendChild(box);
    c.plot.title = c.title;
    requestAnimationFrame(function () { plot(box, tip, c.plot); });
    if (c.rows) {
      var table = h("div", { class: "scroll", hidden: "" }, [dataTable(c.head, c.rows)]);
      card.appendChild(table);
      tableBtn.addEventListener("click", function () {
        var show = table.hasAttribute("hidden");
        if (show) { table.removeAttribute("hidden"); box.setAttribute("hidden", ""); tableBtn.textContent = "Xem biểu đồ"; }
        else { table.setAttribute("hidden", ""); box.removeAttribute("hidden"); tableBtn.textContent = "Xem bảng"; }
      });
    }
    return card;
  }

  function dataTable(head, rows, textCols) {
    textCols = textCols || 1;
    return h("table", null, [
      h("thead", null, [h("tr", null, head.map(function (c, i) { return h("th", { class: i >= textCols ? "num" : "", text: c }); }))]),
      h("tbody", null, rows.map(function (r) { return h("tr", null, r.map(function (c, i) { return h("td", { class: i >= textCols ? "num" : "", text: c === null || c === undefined ? "–" : String(c) }); })); })),
    ]);
  }

  function tableCard(title, head, rows, textCols, note) {
    var card = h("section", { class: "card" }, [h("div", { class: "card-head" }, [h("h2", { text: title })])]);
    if (note) card.appendChild(h("div", { class: "note", text: note }));
    card.appendChild(rows.length ? h("div", { class: "scroll" }, [dataTable(head, rows, textCols)]) : h("div", { class: "empty", text: "Chưa có dữ liệu trong khoảng này." }));
    return card;
  }

  // Horizontal bars for a short ranked list: [{label, value, text}]
  function hbarCard(title, items, note) {
    var card = h("section", { class: "card" }, [h("div", { class: "card-head" }, [h("h2", { text: title })])]);
    if (note) card.appendChild(h("div", { class: "note", text: note }));
    if (!items.length) { card.appendChild(h("div", { class: "empty", text: "Chưa có dữ liệu trong khoảng này." })); return card; }
    var max = Math.max.apply(null, items.map(function (x) { return x.value; }).concat([1]));
    var grid = h("div", { class: "hbar" });
    items.forEach(function (x) {
      var fill = h("div", { class: "fill" }); fill.style.width = Math.max(1, (x.value / max) * 100) + "%";
      grid.appendChild(h("div", { text: x.label })); grid.appendChild(h("div", { class: "track" }, [fill])); grid.appendChild(h("div", { class: "muted", text: x.text }));
    });
    card.appendChild(grid);
    return card;
  }

  function tile(label, value, sub, statusInfo) {
    var kids = [h("div", { class: "label", text: label }), h("div", { class: "value", text: value })];
    if (statusInfo && statusInfo[1]) kids.push(h("div", { class: "status " + statusInfo[1], text: statusInfo[2] + " " + statusInfo[0] }));
    if (sub) kids.push(h("div", { class: "sub", text: sub }));
    return h("div", { class: "card tile" }, kids);
  }
  function tiles(list) { return h("section", { class: "tiles" }, list); }
  function grid(cls, kids) { return h("section", { class: cls }, kids); }

  var TYPE_VI = { running: "Chạy bộ", trail_running: "Chạy trail", treadmill_running: "Chạy máy", track_running: "Chạy sân", indoor_running: "Chạy trong nhà", walking: "Đi bộ", hiking: "Leo núi", road_biking: "Đạp xe đường", cycling: "Đạp xe", indoor_cycling: "Đạp xe trong nhà", strength_training: "Tập sức mạnh", jump_rope: "Nhảy dây", badminton: "Cầu lông", lap_swimming: "Bơi", open_water_swimming: "Bơi nước mở", yoga: "Yoga", other: "Khác" };
  function typeName(t) { return TYPE_VI[t] || (t ? t.replace(/_/g, " ") : "Khác"); }
  var TE_VI = { RECOVERY: "Hồi phục", AEROBIC_BASE: "Nền tảng hiếu khí", TEMPO: "Tempo", LACTATE_THRESHOLD: "Ngưỡng lactate", VO2MAX: "VO2 max", ANAEROBIC_CAPACITY: "Năng lực yếm khí", SPEED: "Tốc độ", NO_BENEFIT: "Không đáng kể", UNKNOWN: "Chưa rõ" };
  function teName(t) { return TE_VI[t] || (t ? t.replace(/_/g, " ").toLowerCase() : "–"); }
  function hrvStatus(st) {
    var map = { BALANCED: ["Cân bằng", "good", "●"], UNBALANCED: ["Lệch", "warn", "▲"], LOW: ["Thấp", "bad", "▼"], POOR: ["Kém", "bad", "▼"] };
    return map[st] || [st || "–", "", ""];
  }
  var QUAL_VI = { EXCELLENT: "Rất tốt", GOOD: "Tốt", FAIR: "Khá", POOR: "Kém" };
  function distName(m) { return m === 1000 ? "1 km" : m === 1609 ? "1 dặm" : m === 5000 ? "5 km" : m === 10000 ? "10 km" : m === 21098 ? "Bán marathon" : m === 42195 ? "Marathon" : fmt(m / 1000, 2) + " km"; }

  // ------------------------------------------------------------ Tổng quan
  function renderOverview(d, view) {
    var t = d.tiles, ex = d.extra || {};
    var list = [
      tile("Chạy bộ 7 ngày", fmt(t.runKm7d) + " km", t.runs7d + " buổi"),
      tile("Ngủ trung bình 7 ngày", t.sleepHours7d === null ? "–" : hm(t.sleepHours7d * 3600), "mỗi đêm"),
      tile("HRV đêm gần nhất", t.hrvLast ? fmt(t.hrvLast.value, 0) + " ms" : "–", t.hrvLast ? "ngày " + shortDate(t.hrvLast.date) : "", t.hrvLast ? hrvStatus(t.hrvLast.status) : null),
      tile("Body Battery", t.bodyBatteryToday ? fmt(t.bodyBatteryToday.highest, 0) + " / " + fmt(t.bodyBatteryToday.lowest, 0) : "–", t.bodyBatteryToday ? "cao / thấp, ngày " + shortDate(t.bodyBatteryToday.date) : ""),
    ];
    if (ex.vo2max) list.push(tile("VO2 max chạy bộ", fmt(ex.vo2max.value, 0), "ngày " + shortDate(ex.vo2max.date)));
    if (ex.steps7d !== null && ex.steps7d !== undefined) list.push(tile("Bước chân 7 ngày", fmt(ex.steps7d, 0), "trung bình mỗi ngày"));
    if (ex.restingHr) list.push(tile("Nhịp tim nghỉ", fmt(ex.restingHr.value, 0) + " bpm", "ngày " + shortDate(ex.restingHr.date)));
    if (ex.stress7d !== null && ex.stress7d !== undefined) list.push(tile("Căng thẳng 7 ngày", fmt(ex.stress7d, 0), "mức trung bình (0–100)"));
    if (ex.weight) list.push(tile("Cân nặng", fmt(ex.weight.kg, 1) + " kg", "ngày " + shortDate(ex.weight.date)));
    view.appendChild(tiles(list));

    var wr = d.weeklyRuns, sl = d.sleep, hv = d.hrv, bb = d.bodyBattery;
    view.appendChild(grid("grid2", [
      chartCard({ title: "Quãng đường chạy theo tuần (km)", plot: { kind: "bar", labels: wr.map(function (w) { return shortDate(w.weekStart); }),
        series: [{ name: "km", color: color(1), values: wr.map(function (w) { return w.km; }) }],
        tipAt: function (i) { return ["Tuần từ " + shortDate(wr[i].weekStart), fmt(wr[i].km) + " km · " + wr[i].runs + " buổi"]; } },
        head: ["Tuần từ", "km", "Buổi"], rows: wr.slice().reverse().map(function (w) { return [shortDate(w.weekStart), fmt(w.km), w.runs]; }) }),
      chartCard({ title: "Giấc ngủ mỗi đêm", plot: { kind: "line", labels: sl.map(function (x) { return shortDate(x.date); }),
        series: [{ name: "Giờ ngủ", color: color(1), values: sl.map(function (x) { return x.hours; }) }], yFmt: function (v) { return fmt(v, 0) + "g"; },
        tipAt: function (i) { return [shortDate(sl[i].date), "Ngủ " + hm(sl[i].hours * 3600), "Điểm " + fmt(sl[i].score, 0)]; } },
        head: ["Ngày", "Giờ ngủ", "Điểm"], rows: sl.slice().reverse().map(function (x) { return [shortDate(x.date), hm(x.hours * 3600), fmt(x.score, 0)]; }) }),
      chartCard({ title: "HRV (ms)", legend: [{ name: "Đêm qua", color: color(1), line: true }, { name: "Trung bình 7 ngày", color: color(2), line: true }],
        plot: { kind: "line", zero: false, labels: hv.map(function (x) { return shortDate(x.date); }), series: [
          { name: "Đêm qua", short: "Đêm", color: color(1), values: hv.map(function (x) { return x.lastNight; }) },
          { name: "Trung bình 7 ngày", short: "TB 7 ngày", color: color(2), values: hv.map(function (x) { return x.weeklyAvg; }) }],
          tipAt: function (i) { return [shortDate(hv[i].date), { color: color(1), text: "Đêm qua " + fmt(hv[i].lastNight, 0) + " ms" }, { color: color(2), text: "TB 7 ngày " + fmt(hv[i].weeklyAvg, 0) + " ms" }, "Trạng thái: " + hrvStatus(hv[i].status)[0]]; } },
        head: ["Ngày", "Đêm qua", "TB 7 ngày", "Trạng thái"], rows: hv.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.lastNight, 0), fmt(x.weeklyAvg, 0), hrvStatus(x.status)[0]]; }) }),
      chartCard({ title: "Body Battery mỗi ngày", legend: [{ name: "Cao nhất", color: color(1), line: true }, { name: "Thấp nhất", color: color(2), line: true }],
        plot: { kind: "line", yMin: 0, yMax: 100, labels: bb.map(function (x) { return shortDate(x.date); }), series: [
          { name: "Cao nhất", short: "Cao", color: color(1), values: bb.map(function (x) { return x.highest; }) },
          { name: "Thấp nhất", short: "Thấp", color: color(2), values: bb.map(function (x) { return x.lowest; }) }],
          tipAt: function (i) { return [shortDate(bb[i].date), { color: color(1), text: "Cao nhất " + fmt(bb[i].highest, 0) }, { color: color(2), text: "Thấp nhất " + fmt(bb[i].lowest, 0) }]; } },
        head: ["Ngày", "Cao nhất", "Thấp nhất"], rows: bb.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.highest, 0), fmt(x.lowest, 0)]; }) }),
    ]));
    view.appendChild(tableCard("Hoạt động gần đây", ["Ngày", "Loại", "Tên", "km", "Phút", "Nhịp tim TB", "Leo (m)"],
      d.recent.map(function (a) { return [shortDate(a.date), typeName(a.type), a.name || "", a.km ? fmt(a.km, 2) : "–", fmt(a.durationMin, 0), fmt(a.avgHr, 0), fmt(a.elevationM, 0)]; }), 3,
      d.byType.map(function (x) { return typeName(x.type) + " " + x.count; }).join(" · ")));
  }

  // ------------------------------------------------------------ Hoạt động
  function renderActivities(d, view) {
    var acts = d.activities, runs = acts.filter(function (a) { return a.type && /run/.test(a.type); }).slice().reverse();
    var totalKm = acts.reduce(function (s2, a) { return s2 + (a.km || 0); }, 0);
    var totalH = acts.reduce(function (s2, a) { return s2 + (a.durationS || 0); }, 0);
    var runKm = runs.reduce(function (s2, a) { return s2 + (a.km || 0); }, 0);
    var vo = last(runs, function (a) { return a.vo2max; });
    var best5 = d.best.filter(function (b) { return b.meters === 5000; })[0], best10 = d.best.filter(function (b) { return b.meters === 10000; })[0];
    view.appendChild(tiles([
      tile("Buổi tập", fmt(acts.length, 0), fmt(totalH / 3600, 1) + " giờ"),
      tile("Tổng quãng đường", fmt(totalKm, 0) + " km", "chạy bộ " + fmt(runKm, 0) + " km"),
      tile("VO2 max", vo ? fmt(vo.vo2max, 0) : "–", vo ? "theo buổi chạy " + shortDate(vo.date) : ""),
      tile("Tốt nhất 5 km", best5 ? mmss(best5.seconds) : "–", best5 ? "ngày " + shortDate(best5.date) : ""),
      tile("Tốt nhất 10 km", best10 ? mmss(best10.seconds) : "–", best10 ? "ngày " + shortDate(best10.date) : ""),
    ]));

    var wk = d.weekly, wl = wk.map(function (w) { return shortDate(w.weekStart); });
    var Z = ["Vùng 1", "Vùng 2", "Vùng 3", "Vùng 4", "Vùng 5"];
    view.appendChild(grid("grid2", [
      chartCard({ title: "Khối lượng theo tuần (km)", legend: [{ name: "Chạy bộ", color: color(1) }, { name: "Môn khác", color: color(2) }],
        plot: { kind: "bar", labels: wl, series: [{ name: "Chạy bộ", color: color(1), values: wk.map(function (w) { return w.runKm; }) }, { name: "Môn khác", color: color(2), values: wk.map(function (w) { return w.otherKm; }) }],
          tipAt: function (i) { return ["Tuần từ " + shortDate(wk[i].weekStart), { color: color(1), text: "Chạy bộ " + fmt(wk[i].runKm) + " km" }, { color: color(2), text: "Môn khác " + fmt(wk[i].otherKm) + " km" }, wk[i].sessions + " buổi · " + fmt(wk[i].hours) + " giờ"]; } },
        head: ["Tuần từ", "Chạy (km)", "Khác (km)", "Giờ", "Buổi"], rows: wk.slice().reverse().map(function (w) { return [shortDate(w.weekStart), fmt(w.runKm), fmt(w.otherKm), fmt(w.hours), w.sessions]; }) }),
      chartCard({ title: "Thời gian theo vùng nhịp tim mỗi tuần (giờ)", legend: Z.map(function (z, i) { return { name: z, color: color(i + 1) }; }),
        plot: { kind: "bar", labels: wl, series: Z.map(function (z, k) { return { name: z, color: color(k + 1), values: wk.map(function (w) { return w.hrZonesS[k] / 3600; }) }; }), yFmt: function (v) { return fmt(v, 1); },
          tipAt: function (i) { return ["Tuần từ " + shortDate(wk[i].weekStart)].concat(Z.map(function (z, k) { return { color: color(k + 1), text: z + ": " + hm(wk[i].hrZonesS[k]) }; })); } },
        head: ["Tuần từ"].concat(Z), rows: wk.slice().reverse().map(function (w) { return [shortDate(w.weekStart)].concat(w.hrZonesS.map(hm)); }) }),
      chartCard({ title: "VO2 max theo các buổi chạy", plot: { kind: "line", zero: false, labels: runs.map(function (a) { return shortDate(a.date); }),
        series: [{ name: "VO2 max", color: color(1), values: runs.map(function (a) { return a.vo2max; }) }],
        tipAt: function (i) { return [shortDate(runs[i].date) + " · " + (runs[i].name || ""), "VO2 max " + fmt(runs[i].vo2max, 0)]; } },
        head: ["Ngày", "VO2 max"], rows: runs.filter(function (a) { return isNum(a.vo2max); }).reverse().map(function (a) { return [shortDate(a.date), fmt(a.vo2max, 0)]; }) }),
      chartCard({ title: "Hiệu quả chạy (mét mỗi nhịp tim)", note: "Quãng đường đi được trên mỗi nhịp tim. Tăng dần nghĩa là chạy nhanh hơn với cùng nhịp tim.",
        plot: { kind: "line", zero: false, labels: runs.map(function (a) { return shortDate(a.date); }), series: [{ name: "m/nhịp", color: color(1), values: runs.map(function (a) { return a.efficiency; }) }], yFmt: function (v) { return fmt(v, 2); },
          tipAt: function (i) { var a = runs[i]; return [shortDate(a.date) + " · " + fmt(a.km, 1) + " km", fmt(a.efficiency, 2) + " m mỗi nhịp", "Pace " + mmss(a.paceSPerKm) + "/km · " + fmt(a.avgHr, 0) + " bpm"]; } },
        head: ["Ngày", "km", "Pace", "Nhịp tim", "m/nhịp"], rows: runs.slice().reverse().map(function (a) { return [shortDate(a.date), fmt(a.km, 1), mmss(a.paceSPerKm), fmt(a.avgHr, 0), fmt(a.efficiency, 2)]; }) }),
    ]));

    var rl = runs.map(function (a) { return shortDate(a.date); });
    function dyn(title, key, unit, digits) {
      return chartCard({ title: title, plot: { kind: "line", small: true, zero: false, labels: rl, series: [{ name: title, color: color(1), values: runs.map(function (a) { return a[key]; }) }],
        tipAt: function (i) { return [shortDate(runs[i].date) + " · " + fmt(runs[i].km, 1) + " km", fmt(runs[i][key], digits) + " " + unit]; } },
        head: ["Ngày", unit], rows: runs.filter(function (a) { return isNum(a[key]); }).reverse().map(function (a) { return [shortDate(a.date), fmt(a[key], digits)]; }) });
    }
    view.appendChild(h("h2", { class: "muted", text: "Kỹ thuật chạy" }));
    view.appendChild(grid("grid3", [
      dyn("Nhịp bước", "cadence", "bước/phút", 0),
      dyn("Độ dài sải bước", "strideCm", "cm", 0),
      dyn("Thời gian tiếp đất", "gctMs", "ms", 0),
      dyn("Dao động dọc", "vertOscCm", "cm", 1),
      dyn("Tỷ lệ dao động dọc", "vertRatio", "%", 1),
      dyn("Công suất trung bình", "avgPower", "W", 0),
    ]));

    var effects = d.teLabels.map(function (x) { return { label: teName(x.label), value: x.count, text: x.count + " buổi" }; });
    var types = d.types.map(function (x) { return { label: typeName(x.type), value: x.hours, text: x.count + " buổi · " + fmt(x.hours, 1) + " giờ" + (x.km ? " · " + fmt(x.km, 0) + " km" : "") }; });
    view.appendChild(grid("grid3", [
      hbarCard("Theo môn (giờ)", types),
      hbarCard("Mục tiêu chính của buổi tập", effects, "Theo nhãn hiệu quả tập luyện của Garmin."),
      tableCard("Thành tích tốt nhất trong khoảng", ["Cự ly", "Thời gian", "Pace", "Ngày"],
        d.best.map(function (b) { return [distName(b.meters), mmss(b.seconds), mmss(b.seconds / (b.meters / 1000)) + "/km", shortDate(b.date)]; }), 1,
        "Đoạn nhanh nhất trong các buổi chạy, do đồng hồ ghi nhận."),
    ]));

    view.appendChild(tableCard("Tất cả hoạt động", ["Ngày", "Loại", "Tên", "km", "Thời gian", "Pace", "Nhịp tim TB", "Tối đa", "Nhịp bước", "Leo (m)", "kcal", "TE hiếu khí", "TE yếm khí", "Mục tiêu", "Body Battery", "Nhiệt độ"],
      acts.map(function (a) {
        return [shortDate(a.date), typeName(a.type), a.name || "", a.km ? fmt(a.km, 2) : "–", mmss(a.durationS), a.paceSPerKm ? mmss(a.paceSPerKm) : "–", fmt(a.avgHr, 0), fmt(a.maxHr, 0), fmt(a.cadence, 0), fmt(a.elevGainM, 0), fmt(a.kcal, 0),
          fmt(a.aerobicTE, 1), fmt(a.anaerobicTE, 1), a.teLabel ? teName(a.teLabel) : "–", isNum(a.bodyBattery) ? (a.bodyBattery > 0 ? "+" : "") + a.bodyBattery : "–",
          isNum(a.tempMin) ? fmt(a.tempMin, 0) + "–" + fmt(a.tempMax, 0) + "°C" : "–"];
      }), 3));
  }

  // ------------------------------------------------------------ Ngủ và phục hồi
  function clockValue(hhmm, evening) {
    if (!hhmm) return null;
    var p = hhmm.split(":"), v = Number(p[0]) + Number(p[1]) / 60;
    return evening && v < 15 ? v + 24 : v;
  }
  function renderRecovery(d, view) {
    var nt = d.nights, hv = d.hrv, bb = d.bodyBattery, nl = nt.map(function (x) { return shortDate(x.date); });
    var n7 = nt.slice(-7), hl = last(hv, function (x) { return x.lastNight; });
    view.appendChild(tiles([
      tile("Ngủ trung bình 7 đêm", hm(avg(n7.map(function (x) { return x.totalS; }))), "điểm TB " + fmt(avg(n7.map(function (x) { return x.score; })), 0)),
      tile("HRV đêm gần nhất", hl ? fmt(hl.lastNight, 0) + " ms" : "–", hl && isNum(hl.balancedLow) ? "vùng cân bằng " + fmt(hl.balancedLow, 0) + "–" + fmt(hl.balancedHigh, 0) : "", hl ? hrvStatus(hl.status) : null),
      tile("Nhịp tim khi ngủ", fmt(avg(n7.map(function (x) { return x.hr; })), 0) + " bpm", "trung bình 7 đêm"),
      tile("Nhịp thở khi ngủ", fmt(avg(n7.map(function (x) { return x.respAvg; })), 1), "lần/phút, 7 đêm"),
      tile("Giờ đi ngủ", clockH(avg(n7.map(function (x) { return clockValue(x.bedtime, true); }))), "thức dậy " + clockH(avg(n7.map(function (x) { return clockValue(x.wake, false); })))),
    ]));
    var ST = [["Ngủ sâu", "deepS"], ["Ngủ nông", "lightS"], ["REM", "remS"], ["Thức", "awakeS"]];
    view.appendChild(chartCard({ title: "Các giai đoạn giấc ngủ mỗi đêm (giờ)", wide: true, legend: ST.map(function (x, i) { return { name: x[0], color: color(i + 1) }; }),
      plot: { kind: "bar", wide: true, labels: nl, series: ST.map(function (x, i) { return { name: x[0], color: color(i + 1), values: nt.map(function (n) { return isNum(n[x[1]]) ? n[x[1]] / 3600 : null; }) }; }), yFmt: function (v) { return fmt(v, 0) + "g"; },
        tipAt: function (i) { var n = nt[i]; return [longDate(n.date) + " · tổng " + hm(n.totalS)].concat(ST.map(function (x, k) { return { color: color(k + 1), text: x[0] + " " + hm(n[x[1]]) }; })).concat(["Điểm " + fmt(n.score, 0) + (n.quality ? " (" + (QUAL_VI[n.quality] || n.quality) + ")" : "")]); } },
      head: ["Ngày", "Tổng", "Sâu", "Nông", "REM", "Thức", "Điểm", "Đi ngủ", "Dậy", "Lần thức giấc"],
      rows: nt.slice().reverse().map(function (n) { return [shortDate(n.date), hm(n.totalS), hm(n.deepS), hm(n.lightS), hm(n.remS), hm(n.awakeS), fmt(n.score, 0), n.bedtime || "–", n.wake || "–", fmt(n.awakeCount, 0)]; }) }));

    view.appendChild(grid("grid2", [
      chartCard({ title: "Điểm giấc ngủ", plot: { kind: "line", yMin: 0, yMax: 100, labels: nl, series: [{ name: "Điểm", color: color(1), values: nt.map(function (n) { return n.score; }) }],
        tipAt: function (i) { return [shortDate(nt[i].date), "Điểm " + fmt(nt[i].score, 0) + (nt[i].quality ? " · " + (QUAL_VI[nt[i].quality] || nt[i].quality) : "")]; } },
        head: ["Ngày", "Điểm"], rows: nt.slice().reverse().map(function (n) { return [shortDate(n.date), fmt(n.score, 0)]; }) }),
      chartCard({ title: "Giờ đi ngủ và thức dậy", legend: [{ name: "Đi ngủ", color: color(1), line: true }, { name: "Thức dậy", color: color(2), line: true }],
        plot: { kind: "line", zero: false, yStep: 2, labels: nl, yFmt: clockH, series: [
          { name: "Đi ngủ", short: "Đi ngủ", color: color(1), values: nt.map(function (n) { return clockValue(n.bedtime, true); }) },
          { name: "Thức dậy", short: "Dậy", color: color(2), values: nt.map(function (n) { var w = clockValue(n.wake, false); return isNum(w) ? w + 24 : null; }) }],
          tipAt: function (i) { return [shortDate(nt[i].date), { color: color(1), text: "Đi ngủ " + (nt[i].bedtime || "–") }, { color: color(2), text: "Thức dậy " + (nt[i].wake || "–") }]; } },
        head: ["Ngày", "Đi ngủ", "Thức dậy"], rows: nt.slice().reverse().map(function (n) { return [shortDate(n.date), n.bedtime || "–", n.wake || "–"]; }) }),
      chartCard({ title: "HRV ban đêm và vùng cân bằng (ms)", note: "Dải tô màu là vùng cân bằng Garmin tính theo nền của bạn.",
        legend: [{ name: "Đêm qua", color: color(1), line: true }, { name: "Trung bình 7 ngày", color: color(2), line: true }],
        plot: { kind: "line", zero: false, labels: hv.map(function (x) { return shortDate(x.date); }),
          band: { lo: hv.map(function (x) { return x.balancedLow; }), hi: hv.map(function (x) { return x.balancedHigh; }) },
          series: [{ name: "Đêm qua", short: "Đêm", color: color(1), values: hv.map(function (x) { return x.lastNight; }) }, { name: "Trung bình 7 ngày", short: "TB 7 ngày", color: color(2), values: hv.map(function (x) { return x.weeklyAvg; }) }],
          tipAt: function (i) { var x = hv[i]; return [shortDate(x.date), { color: color(1), text: "Đêm qua " + fmt(x.lastNight, 0) + " ms" }, { color: color(2), text: "TB 7 ngày " + fmt(x.weeklyAvg, 0) + " ms" }, "Cân bằng " + fmt(x.balancedLow, 0) + "–" + fmt(x.balancedHigh, 0) + " · " + hrvStatus(x.status)[0]]; } },
        head: ["Ngày", "Đêm qua", "TB 7 ngày", "Cao nhất 5 phút", "Vùng cân bằng", "Trạng thái"],
        rows: hv.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.lastNight, 0), fmt(x.weeklyAvg, 0), fmt(x.high5, 0), isNum(x.balancedLow) ? fmt(x.balancedLow, 0) + "–" + fmt(x.balancedHigh, 0) : "–", hrvStatus(x.status)[0]]; }) }),
      chartCard({ title: "Body Battery: nạp và tiêu hao mỗi ngày", legend: [{ name: "Nạp vào", color: color(1), line: true }, { name: "Tiêu hao", color: color(2), line: true }],
        plot: { kind: "line", labels: bb.map(function (x) { return shortDate(x.date); }), series: [{ name: "Nạp vào", short: "Nạp", color: color(1), values: bb.map(function (x) { return x.charged; }) }, { name: "Tiêu hao", short: "Tiêu hao", color: color(2), values: bb.map(function (x) { return x.drained; }) }],
          tipAt: function (i) { var x = bb[i]; return [shortDate(x.date), { color: color(1), text: "Nạp " + fmt(x.charged, 0) }, { color: color(2), text: "Tiêu hao " + fmt(x.drained, 0) }, "Cao " + fmt(x.highest, 0) + " · thấp " + fmt(x.lowest, 0)]; } },
        head: ["Ngày", "Nạp", "Tiêu hao", "Cao nhất", "Thấp nhất"], rows: bb.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.charged, 0), fmt(x.drained, 0), fmt(x.highest, 0), fmt(x.lowest, 0)]; }) }),
    ]));
    function nightLine(title, key, unit, digits, extra) {
      return chartCard({ title: title, plot: { kind: "line", small: true, zero: false, labels: nl, series: [{ name: title, color: color(1), values: nt.map(function (n) { return n[key]; }) }],
        tipAt: function (i) { return [shortDate(nt[i].date), fmt(nt[i][key], digits) + " " + unit].concat(extra ? [extra(nt[i])] : []); } },
        head: ["Ngày", unit], rows: nt.filter(function (n) { return isNum(n[key]); }).reverse().map(function (n) { return [shortDate(n.date), fmt(n[key], digits)]; }) });
    }
    view.appendChild(grid("grid3", [
      nightLine("Nhịp tim trung bình khi ngủ", "hr", "bpm", 0),
      nightLine("Nhịp thở khi ngủ", "respAvg", "lần/phút", 0, function (n) { return "Thấp " + fmt(n.respLow, 0) + " · cao " + fmt(n.respHigh, 0); }),
      nightLine("Căng thẳng khi ngủ", "stress", "điểm", 0),
    ]));
  }

  // ------------------------------------------------------------ Hằng ngày
  function renderDaily(d, view) {
    var ds = d.days, dl = ds.map(function (x) { return shortDate(x.date); }), w7 = ds.slice(-7);
    var rhr = last(ds, function (x) { return x.restingHr; });
    var wk = d.weeklyIntensity, thisWeek = wk.length ? wk[wk.length - 1] : null;
    var goal = last(ds, function (x) { return x.stepGoal; });
    view.appendChild(tiles([
      tile("Bước chân 7 ngày", fmt(avg(w7.map(function (x) { return x.steps; })), 0), "trung bình mỗi ngày"),
      tile("Nhịp tim nghỉ", rhr ? fmt(rhr.restingHr, 0) + " bpm" : "–", rhr ? "ngày " + shortDate(rhr.date) : ""),
      tile("Căng thẳng 7 ngày", fmt(avg(w7.map(function (x) { return x.stressAvg; })), 0), "mức trung bình (0–100)"),
      tile("Phút vận động tuần này", thisWeek ? fmt(thisWeek.total, 0) : "–", d.intensityGoal ? "mục tiêu " + fmt(d.intensityGoal, 0) + " phút" : ""),
      tile("Calo vận động 7 ngày", fmt(avg(w7.map(function (x) { return x.kcalActive; })), 0) + " kcal", "trung bình mỗi ngày"),
      tile("Nhịp thở khi thức", fmt(avg(w7.map(function (x) { return x.respAvg; })), 0), "lần/phút, 7 ngày"),
    ]));
    view.appendChild(chartCard({ title: "Bước chân mỗi ngày", wide: true,
      plot: { kind: "bar", wide: true, labels: dl, series: [{ name: "Bước", color: color(1), values: ds.map(function (x) { return x.steps; }) }],
        refLine: goal ? { value: goal.stepGoal, label: "Mục tiêu " + fmt(goal.stepGoal, 0) } : undefined,
        tipAt: function (i) { var x = ds[i]; return [longDate(x.date), fmt(x.steps, 0) + " bước · " + fmt(x.distanceKm, 1) + " km", "Leo " + fmt(x.floors, 0) + " tầng"]; } },
      head: ["Ngày", "Bước", "km", "Tầng"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.steps, 0), fmt(x.distanceKm, 1), fmt(x.floors, 0)]; }) }));

    var SL = ["Nghỉ ngơi", "Thấp", "Vừa", "Cao"];
    view.appendChild(grid("grid2", [
      chartCard({ title: "Nhịp tim nghỉ (bpm)", note: "Giá trị Garmin ghi cho từng ngày; ngày không đeo đồng hồ có thể lệch.",
        plot: { kind: "line", zero: false, labels: dl, series: [{ name: "Nhịp tim nghỉ", color: color(1), values: ds.map(function (x) { return x.restingHr; }) }],
          tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), "Nghỉ " + fmt(x.restingHr, 0) + " bpm", "Thấp " + fmt(x.hrMin, 0) + " · cao " + fmt(x.hrMax, 0)]; } },
        head: ["Ngày", "Nghỉ", "Thấp nhất", "Cao nhất"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.restingHr, 0), fmt(x.hrMin, 0), fmt(x.hrMax, 0)]; }) }),
      chartCard({ title: "Mức căng thẳng trung bình", plot: { kind: "line", yMin: 0, yMax: 100, labels: dl, series: [{ name: "Căng thẳng", color: color(1), values: ds.map(function (x) { return x.stressAvg; }) }],
          tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), "Trung bình " + fmt(x.stressAvg, 0), "Cao nhất " + fmt(x.stressMax, 0)]; } },
        head: ["Ngày", "Trung bình", "Cao nhất"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.stressAvg, 0), fmt(x.stressMax, 0)]; }) }),
      chartCard({ title: "Thời gian theo mức căng thẳng (giờ)", legend: SL.map(function (n, k) { return { name: n, color: color(k + 1) }; }),
        plot: { kind: "bar", labels: dl, series: SL.map(function (n, k) { return { name: n, color: color(k + 1), values: ds.map(function (x) { return x.stressMin ? x.stressMin[k] / 60 : null; }) }; }),
          tipAt: function (i) { var x = ds[i]; return [shortDate(x.date)].concat(SL.map(function (n, k) { return { color: color(k + 1), text: n + " " + (x.stressMin ? hm(x.stressMin[k] * 60) : "–") }; })); } },
        head: ["Ngày"].concat(SL), rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date)].concat(x.stressMin ? x.stressMin.map(function (m) { return hm(m * 60); }) : ["–", "–", "–", "–"]); }) }),
      chartCard({ title: "Phút vận động theo tuần", note: "Tính như Garmin: phút mạnh được nhân đôi.", legend: [{ name: "Vừa", color: color(1) }, { name: "Mạnh (x2)", color: color(2) }],
        plot: { kind: "bar", labels: wk.map(function (w) { return shortDate(w.weekStart); }), refLine: d.intensityGoal ? { value: d.intensityGoal, label: "Mục tiêu " + fmt(d.intensityGoal, 0) } : undefined,
          series: [{ name: "Vừa", color: color(1), values: wk.map(function (w) { return w.moderate; }) }, { name: "Mạnh (x2)", color: color(2), values: wk.map(function (w) { return w.vigorous * 2; }) }],
          tipAt: function (i) { var w = wk[i]; return ["Tuần từ " + shortDate(w.weekStart), { color: color(1), text: "Vừa " + fmt(w.moderate, 0) + " phút" }, { color: color(2), text: "Mạnh " + fmt(w.vigorous, 0) + " phút" }, "Tổng " + fmt(w.total, 0)]; } },
        head: ["Tuần từ", "Vừa", "Mạnh", "Tổng"], rows: wk.slice().reverse().map(function (w) { return [shortDate(w.weekStart), fmt(w.moderate, 0), fmt(w.vigorous, 0), fmt(w.total, 0)]; }) }),
      chartCard({ title: "Năng lượng tiêu hao (kcal)", legend: [{ name: "Nghỉ", color: color(1) }, { name: "Vận động", color: color(2) }],
        plot: { kind: "bar", labels: dl, series: [{ name: "Nghỉ", color: color(1), values: ds.map(function (x) { return x.kcalResting; }) }, { name: "Vận động", color: color(2), values: ds.map(function (x) { return x.kcalActive; }) }],
          tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), { color: color(1), text: "Nghỉ " + fmt(x.kcalResting, 0) }, { color: color(2), text: "Vận động " + fmt(x.kcalActive, 0) }, "Tổng " + fmt(x.kcalTotal, 0) + " kcal"]; } },
        head: ["Ngày", "Nghỉ", "Vận động", "Tổng"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.kcalResting, 0), fmt(x.kcalActive, 0), fmt(x.kcalTotal, 0)]; }) }),
      chartCard({ title: "Nhịp thở khi thức (lần/phút)", plot: { kind: "line", zero: false, labels: dl, series: [{ name: "Trung bình", color: color(1), values: ds.map(function (x) { return x.respAvg; }) }],
          tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), "Trung bình " + fmt(x.respAvg, 0), "Thấp " + fmt(x.respMin, 0) + " · cao " + fmt(x.respMax, 0)]; } },
        head: ["Ngày", "Trung bình", "Thấp", "Cao"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.respAvg, 0), fmt(x.respMin, 0), fmt(x.respMax, 0)]; }) }),
    ]));
    var hasSpo2 = ds.some(function (x) { return isNum(x.spo2Avg) || isNum(x.spo2Sleep); });
    var hasWater = ds.some(function (x) { return x.hydrationMl > 0; });
    var more = [];
    if (hasSpo2) more.push(chartCard({ title: "SpO2 (%)", legend: [{ name: "Trung bình", color: color(1), line: true }, { name: "Thấp nhất", color: color(2), line: true }],
      plot: { kind: "line", zero: false, labels: dl, series: [{ name: "Trung bình", short: "TB", color: color(1), values: ds.map(function (x) { return x.spo2Avg; }) }, { name: "Thấp nhất", short: "Thấp", color: color(2), values: ds.map(function (x) { return x.spo2Low; }) }],
        tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), { color: color(1), text: "Trung bình " + fmt(x.spo2Avg, 0) + "%" }, { color: color(2), text: "Thấp nhất " + fmt(x.spo2Low, 0) + "%" }, "Khi ngủ " + fmt(x.spo2Sleep, 0) + "%"]; } },
      head: ["Ngày", "TB", "Thấp nhất", "Khi ngủ"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.spo2Avg, 0), fmt(x.spo2Low, 0), fmt(x.spo2Sleep, 0)]; }) }));
    if (hasWater) more.push(chartCard({ title: "Lượng nước uống (ml)", plot: { kind: "bar", labels: dl, series: [{ name: "ml", color: color(1), values: ds.map(function (x) { return x.hydrationMl; }) }],
        tipAt: function (i) { var x = ds[i]; return [shortDate(x.date), fmt(x.hydrationMl, 0) + " ml", "Mục tiêu " + fmt(x.hydrationGoalMl, 0) + " ml"]; } },
      head: ["Ngày", "ml", "Mục tiêu"], rows: ds.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.hydrationMl, 0), fmt(x.hydrationGoalMl, 0)]; }) }));
    if (more.length) view.appendChild(grid("grid2", more));
    var missing = [];
    if (!hasSpo2) missing.push("SpO2");
    if (!hasWater) missing.push("lượng nước uống");
    if (missing.length) view.appendChild(h("div", { class: "muted", text: "Chưa có dữ liệu " + missing.join(" và ") + " trong khoảng này. Đồng hồ cần bật đo SpO2, và lượng nước cần ghi trong Garmin Connect." }));
  }

  // ------------------------------------------------------------ Cơ thể
  var COMP_VI = { vigorousDaysAvg: ["Số ngày vận động mạnh mỗi tuần", 1], vigorousMinutesAvg: ["Phút vận động mạnh mỗi tuần", 0], rhr: ["Nhịp tim nghỉ (bpm)", 0], bmi: ["BMI", 1], bodyFat: ["Tỷ lệ mỡ (%)", 1] };
  var SPORT_VI = { DEFAULT: "Mặc định", RUNNING: "Chạy bộ", CYCLING: "Đạp xe", SWIMMING: "Bơi" };
  function renderBody(d, view) {
    var ws = d.weights, lw = last(ws, function (x) { return x.kg; }), fa = d.fitnessAge.length ? d.fitnessAge[d.fitnessAge.length - 1] : null;
    var vo = d.vo2max.length ? d.vo2max[d.vo2max.length - 1] : null, run = d.zones.filter(function (z) { return z.sport === "RUNNING"; })[0] || d.zones[0];
    view.appendChild(tiles([
      tile("Cân nặng", lw ? fmt(lw.kg, 1) + " kg" : "–", lw ? "ngày " + shortDate(lw.date) : "Chưa có lần cân nào"),
      tile("BMI", lw ? fmt(lw.bmi, 1) : "–", ""),
      tile("Tuổi thể lực", fa ? fmt(fa.fitnessAge, 1) : "–", fa ? "tuổi thật " + fmt(fa.chronologicalAge, 0) + ", có thể đạt " + fmt(fa.achievable, 1) : ""),
      tile("VO2 max chạy bộ", vo ? fmt(vo.value, 0) : "–", vo ? "ngày " + shortDate(vo.date) : ""),
      tile("Nhịp tim tối đa", run ? fmt(run.maxHr, 0) + " bpm" : "–", run && run.lthr ? "ngưỡng lactate " + fmt(run.lthr, 0) + " bpm" : ""),
    ]));
    view.appendChild(grid("grid2", [
      chartCard({ title: "Cân nặng (kg)", empty: "Chưa có lần cân nào trong khoảng này.",
        plot: { kind: "line", zero: false, labels: ws.map(function (x) { return shortDate(x.date); }), series: [{ name: "kg", color: color(1), values: ws.map(function (x) { return x.kg; }), dots: true }],
          tipAt: function (i) { var x = ws[i]; return [longDate(x.date), fmt(x.kg, 1) + " kg · BMI " + fmt(x.bmi, 1)].concat(isNum(x.bodyFatPct) ? ["Mỡ " + fmt(x.bodyFatPct, 1) + "%"] : []); } },
        head: ["Ngày", "kg", "BMI", "Mỡ %", "Cơ (kg)", "Nước %", "Xương (kg)"],
        rows: ws.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.kg, 1), fmt(x.bmi, 1), fmt(x.bodyFatPct, 1), fmt(x.muscleKg, 1), fmt(x.bodyWaterPct, 1), fmt(x.boneKg, 1)]; }) }),
      chartCard({ title: "VO2 max chạy bộ", plot: { kind: "line", zero: false, labels: d.vo2max.map(function (x) { return shortDate(x.date); }), series: [{ name: "VO2 max", color: color(1), values: d.vo2max.map(function (x) { return x.value; }), dots: true }],
          tipAt: function (i) { return [longDate(d.vo2max[i].date), "VO2 max " + fmt(d.vo2max[i].value, 0)]; } },
        head: ["Ngày", "VO2 max"], rows: d.vo2max.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.value, 0)]; }) }),
      chartCard({ title: "Tuổi thể lực", note: "Garmin cập nhật mỗi ngày; dữ liệu được lưu từ khi có bộ thu thập mới.", legend: [{ name: "Tuổi thể lực", color: color(1), line: true }, { name: "Tuổi thật", color: color(2), line: true }],
        plot: { kind: "line", zero: false, labels: d.fitnessAge.map(function (x) { return shortDate(x.date); }), series: [
          { name: "Tuổi thể lực", short: "Thể lực", color: color(1), values: d.fitnessAge.map(function (x) { return x.fitnessAge; }), dots: true },
          { name: "Tuổi thật", short: "Tuổi thật", color: color(2), values: d.fitnessAge.map(function (x) { return x.chronologicalAge; }), dots: true }],
          tipAt: function (i) { var x = d.fitnessAge[i]; return [longDate(x.date), { color: color(1), text: "Tuổi thể lực " + fmt(x.fitnessAge, 1) }, { color: color(2), text: "Tuổi thật " + fmt(x.chronologicalAge, 0) }, "Có thể đạt " + fmt(x.achievable, 1)]; } },
        head: ["Ngày", "Tuổi thể lực", "Tuổi thật", "Có thể đạt"], rows: d.fitnessAge.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.fitnessAge, 1), fmt(x.chronologicalAge, 0), fmt(x.achievable, 1)]; }) }),
      tableCard("Yếu tố của tuổi thể lực", ["Yếu tố", "Hiện tại", "Mục tiêu", "Tuổi nếu đạt"],
        d.fitnessComponents.map(function (c) { var m = COMP_VI[c.key] || [c.key, 1]; return [m[0], fmt(c.value, m[1]), fmt(c.target, m[1]), fmt(c.potentialAge, 1)]; }), 1,
        "Garmin cho biết tuổi thể lực sẽ giảm về đâu nếu đạt mục tiêu từng yếu tố."),
    ]));
    view.appendChild(tableCard("Vùng nhịp tim đang cài trên Garmin (bpm)", ["Môn", "Vùng 1", "Vùng 2", "Vùng 3", "Vùng 4", "Vùng 5", "Tối đa", "Nghỉ", "Ngưỡng lactate"],
      d.zones.map(function (z) {
        var f = z.floors, rng = function (k) { return isNum(f[k]) ? fmt(f[k], 0) + "–" + fmt(k < 4 && isNum(f[k + 1]) ? f[k + 1] - 1 : z.maxHr, 0) : "–"; };
        return [SPORT_VI[z.sport] || z.sport, rng(0), rng(1), rng(2), rng(3), rng(4), fmt(z.maxHr, 0), fmt(z.restingHr, 0), fmt(z.lthr, 0)];
      }), 1, "Đây là thiết lập vùng tim trong Garmin Connect, dùng để chia thời gian theo vùng ở trang Hoạt động."));
  }

  var RENDER = { overview: renderOverview, activities: renderActivities, recovery: renderRecovery, daily: renderDaily, body: renderBody };

  function showLogin(msg) {
    el("app").setAttribute("hidden", ""); el("login").removeAttribute("hidden");
    el("login-err").textContent = msg || "";
  }

  function syncLine(d) {
    var r = d.range ? shortDate(d.range.from) + " – " + shortDate(d.range.to) : "";
    var ls = d.lastSync;
    if (ls === undefined) return;
    el("sync-line").textContent = r + " · " + (ls ? "Đồng bộ lần cuối " + new Date(ls.finishedAt).toLocaleString("vi-VN") + (ls.status === "ok" ? "" : " (" + ls.status + ")") : "Chưa có lần đồng bộ nào");
  }

  function load() {
    var token = localStorage.getItem(KEY);
    if (!token) return showLogin();
    Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === state.tab)); });
    var seq = ++state.seq, view = el("view");
    view.setAttribute("aria-busy", "true");
    fetch(TABS[state.tab] + "?days=" + state.days, { headers: { Authorization: "Bearer " + token }, cache: "no-store" })
      .then(function (res) {
        if (res.status === 401) { localStorage.removeItem(KEY); throw new Error("Token không đúng."); }
        if (!res.ok) throw new Error("Lỗi " + res.status + " khi tải dữ liệu.");
        return res.json();
      })
      .then(function (data) {
        if (seq !== state.seq) return;
        el("login").setAttribute("hidden", ""); el("app").removeAttribute("hidden");
        view.textContent = ""; view.removeAttribute("aria-busy");
        syncLine(data);
        RENDER[state.tab](data, view);
      })
      .catch(function (e) { if (seq === state.seq) showLogin(e.message); });
  }

  function tabFromHash() { var t = location.hash.replace("#", ""); return TABS[t] ? t : "overview"; }

  el("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    localStorage.setItem(KEY, el("token").value.trim());
    el("token").value = "";
    load();
  });
  el("logout").addEventListener("click", function () { localStorage.removeItem(KEY); showLogin(); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-days]"), function (b) {
    b.addEventListener("click", function () {
      state.days = Number(b.getAttribute("data-days"));
      Array.prototype.forEach.call(document.querySelectorAll("[data-days]"), function (o) { o.setAttribute("aria-pressed", String(o === b)); });
      load();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (b) {
    b.addEventListener("click", function () { location.hash = b.getAttribute("data-tab"); });
  });
  window.addEventListener("hashchange", function () { state.tab = tabFromHash(); load(); });
  state.tab = tabFromHash();
  load();
})();
</script>
</body>
</html>
`;
