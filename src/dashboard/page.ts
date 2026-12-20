/**
 * The dashboard page: one self-contained HTML document (styles and script inline,
 * no external requests). It holds no data; the script asks for the admin token,
 * keeps it in this browser's localStorage, and reads /v1/dashboard with it.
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
  --surface-0: #f6f6f4;
  --surface-1: #ffffff;
  --border: #e3e3e0;
  --grid: #ececea;
  --text-primary: #191919;
  --text-secondary: #666666;
  --series-1: #257de0;
  --series-2: #f47230;
  --good: #006c10;
  --warn: #8a5a00;
  --bad: #b3261e;
}
@media (prefers-color-scheme: dark) {
  .viz-root {
    color-scheme: dark;
    --surface-0: #111111;
    --surface-1: #191919;
    --border: #2c2c2c;
    --grid: #262626;
    --text-primary: #efefef;
    --text-secondary: #9c9c9c;
    --series-1: #338ced;
    --series-2: #e76624;
    --good: #0aac23;
    --warn: #fbb315;
    --bad: #eb6263;
  }
}
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.viz-root { background: var(--surface-0); color: var(--text-primary); min-height: 100vh; }
header { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 16px 20px; }
h1 { font-size: 18px; margin: 0; }
.muted { color: var(--text-secondary); }
.controls { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
button, input { font: inherit; color: inherit; }
button { background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; cursor: pointer; }
button[aria-pressed="true"] { border-color: var(--series-1); color: var(--series-1); font-weight: 600; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }
main { padding: 0 20px 32px; display: grid; gap: 16px; max-width: 1200px; margin: 0 auto; }
.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
.tile .label { font-size: 12px; color: var(--text-secondary); }
.tile .value { font-size: 28px; font-weight: 650; margin-top: 2px; font-variant-numeric: tabular-nums; }
.tile .sub { font-size: 12px; color: var(--text-secondary); }
.grid2 { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); }
.card h2 { font-size: 14px; margin: 0; }
.card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.legend { display: flex; gap: 14px; font-size: 12px; color: var(--text-secondary); }
.legend i { display: inline-block; width: 12px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 5px; }
.chart { position: relative; }
.chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.axis text { fill: var(--text-secondary); font-size: 11px; }
.gridline { stroke: var(--grid); stroke-width: 1; }
.tip { position: absolute; pointer-events: none; background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; font-size: 12px; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,.12); display: none; z-index: 2; }
.tip .b { font-weight: 600; }
.linkbtn { background: none; border: none; padding: 0; color: var(--text-secondary); text-decoration: underline; font-size: 12px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); font-size: 13px; }
th { color: var(--text-secondary); font-weight: 500; }
td.num, th.num { text-align: right; }
.status { font-size: 12px; font-weight: 600; }
.status.good { color: var(--good); } .status.warn { color: var(--warn); } .status.bad { color: var(--bad); }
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
  <main>
    <section class="tiles" id="tiles" aria-label="7 ngày gần nhất"></section>
    <section class="grid2">
      <div class="card" id="c-runs"></div>
      <div class="card" id="c-sleep"></div>
      <div class="card" id="c-hrv"></div>
      <div class="card" id="c-bb"></div>
    </section>
    <section class="card" id="c-recent"></section>
  </main>
</div>

<script nonce="__NONCE__">
(function () {
  "use strict";
  var KEY = "garmin-dashboard-token";
  var days = 90;
  var el = function (id) { return document.getElementById(id); };

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  function s(tag, attrs) {
    var node = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }
  function fmt(n, d) { return n === null || n === undefined ? "–" : Number(n).toLocaleString("vi-VN", { maximumFractionDigits: d === undefined ? 1 : d }); }
  function shortDate(iso) { if (!iso) return "–"; var p = iso.slice(0, 10).split("-"); return p[2] + "/" + p[1]; }
  function hoursText(hrs) { if (hrs === null || hrs === undefined) return "–"; var m = Math.round(hrs * 60); return Math.floor(m / 60) + "g" + String(m % 60).padStart(2, "0"); }
  function niceMax(v) { if (!(v > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(v))); var n = v / p; var m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10; return m * p; }

  // ---- chart card scaffolding: title, legend, chart, tooltip and a table view ----
  function card(container, title, legend, buildChart, tableRows, tableHead) {
    container.textContent = "";
    var tableBtn = h("button", { class: "linkbtn", type: "button", text: "Xem bảng" });
    var head = h("div", { class: "card-head" }, [h("h2", { text: title }), tableBtn]);
    container.appendChild(head);
    if (legend && legend.length > 1) {
      container.appendChild(h("div", { class: "legend" }, legend.map(function (l) {
        var sw = h("i"); sw.style.background = l.color;
        return h("span", null, [sw, document.createTextNode(l.name)]);
      })));
    }
    var chartBox = h("div", { class: "chart" });
    var tip = h("div", { class: "tip", role: "status" });
    chartBox.appendChild(tip);
    container.appendChild(chartBox);
    buildChart(chartBox, tip);
    var table = h("table", { hidden: "" }, [
      h("thead", null, [h("tr", null, tableHead.map(function (c, i) { return h("th", { class: i ? "num" : "", text: c }); }))]),
      h("tbody", null, tableRows.map(function (r) { return h("tr", null, r.map(function (c, i) { return h("td", { class: i ? "num" : "", text: c }); })); })),
    ]);
    container.appendChild(table);
    tableBtn.addEventListener("click", function () {
      var show = table.hasAttribute("hidden");
      if (show) { table.removeAttribute("hidden"); chartBox.setAttribute("hidden", ""); tableBtn.textContent = "Xem biểu đồ"; }
      else { table.setAttribute("hidden", ""); chartBox.removeAttribute("hidden"); tableBtn.textContent = "Xem bảng"; }
    });
  }

  function showTip(tip, box, x, y, lines) {
    tip.textContent = "";
    lines.forEach(function (l, i) { tip.appendChild(h("div", { text: l, class: i === 0 ? "b" : "" })); });
    tip.style.display = "block";
    var bw = box.clientWidth, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(bw - tw, x - tw / 2)) + "px";
    tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + "px";
  }

  var W = 560, H = 220, PAD = { l: 36, r: 44, t: 10, b: 24 };

  function axes(svg, maxY, ticks, labels) {
    var ih = H - PAD.t - PAD.b;
    var g = s("g", { class: "axis" });
    for (var i = 0; i <= ticks; i++) {
      var v = (maxY / ticks) * i, y = PAD.t + ih - (v / maxY) * ih;
      g.appendChild(s("line", { class: "gridline", x1: PAD.l, x2: W - PAD.r, y1: y, y2: y }));
      var t = s("text", { x: PAD.l - 6, y: y + 4, "text-anchor": "end" }); t.textContent = fmt(v, 0); g.appendChild(t);
    }
    labels.forEach(function (lb) {
      var t = s("text", { x: lb.x, y: H - 6, "text-anchor": "middle" }); t.textContent = lb.text; g.appendChild(t);
    });
    svg.appendChild(g);
  }

  function pickLabels(n, xAt, textAt, maxLabels) {
    var step = Math.max(1, Math.ceil(n / maxLabels)), out = [];
    for (var i = 0; i < n; i += step) out.push({ x: xAt(i), text: textAt(i) });
    return out;
  }

  // Bars for one series. points: [{label, value, tip: [lines]}]
  function barChart(box, tip, points, color) {
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img" });
    var iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, n = points.length || 1;
    var maxY = niceMax(Math.max.apply(null, points.map(function (p) { return p.value || 0; }).concat([0])));
    var slot = iw / n, bw = Math.max(2, Math.min(28, slot - 2));
    var xAt = function (i) { return PAD.l + slot * i + slot / 2; };
    axes(svg, maxY, 4, pickLabels(n, xAt, function (i) { return points[i].label; }, 8));
    points.forEach(function (p, i) {
      var v = p.value || 0, hgt = (v / maxY) * ih, x = xAt(i) - bw / 2, y = PAD.t + ih - hgt;
      if (hgt > 0) {
        var r = Math.min(4, bw / 2, hgt);
        var d = "M" + x + "," + (PAD.t + ih) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y +
          "H" + (x + bw - r) + "Q" + (x + bw) + "," + y + " " + (x + bw) + "," + (y + r) + "V" + (PAD.t + ih) + "Z";
        svg.appendChild(s("path", { d: d, fill: color }));
      }
      var hit = s("rect", { x: PAD.l + slot * i, y: PAD.t, width: slot, height: ih, fill: "transparent" });
      hit.addEventListener("mouseenter", function () {
        var rect = svg.getBoundingClientRect(), k = rect.width / W;
        showTip(tip, box, xAt(i) * k, Math.min(y, PAD.t + ih - 4) * k, p.tip);
      });
      hit.addEventListener("mouseleave", function () { tip.style.display = "none"; });
      svg.appendChild(hit);
    });
    box.appendChild(svg);
  }

  // Lines over a shared x index. series: [{name, color, values:[number|null]}], xLabels:[text], tipAt(i) -> lines
  function lineChart(box, tip, series, xLabels, tipAt, fixedMax) {
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img" });
    var iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, n = xLabels.length;
    var all = [];
    series.forEach(function (se) { se.values.forEach(function (v) { if (v !== null && v !== undefined) all.push(v); }); });
    var maxY = fixedMax || niceMax(Math.max.apply(null, all.concat([1])));
    var xAt = function (i) { return PAD.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1)); };
    var yAt = function (v) { return PAD.t + ih - (v / maxY) * ih; };
    axes(svg, maxY, 4, pickLabels(n, xAt, function (i) { return xLabels[i]; }, 7));
    var lastPoints = [];
    series.forEach(function (se) {
      var d = "", pen = false, last = null;
      se.values.forEach(function (v, i) {
        if (v === null || v === undefined) { pen = false; return; }
        d += (pen ? "L" : "M") + xAt(i).toFixed(1) + "," + yAt(v).toFixed(1); pen = true; last = { x: xAt(i), y: yAt(v) };
      });
      svg.appendChild(s("path", { d: d, fill: "none", stroke: se.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      if (last) lastPoints.push({ p: last, se: se });
    });
    // Direct labels at line ends (at most 2 series here), nudged apart if close.
    if (series.length > 1) {
      lastPoints.sort(function (a, b) { return a.p.y - b.p.y; });
      for (var j = 1; j < lastPoints.length; j++) if (lastPoints[j].p.y - lastPoints[j - 1].p.y < 13) lastPoints[j].p = { x: lastPoints[j].p.x, y: lastPoints[j - 1].p.y + 13 };
      lastPoints.forEach(function (lp) {
        var t = s("text", { x: lp.p.x + 6, y: lp.p.y + 4, "font-size": 11, fill: "currentColor" }); t.textContent = lp.se.short || lp.se.name; svg.appendChild(t);
      });
    }
    var cross = s("line", { x1: 0, x2: 0, y1: PAD.t, y2: PAD.t + ih, stroke: "currentColor", "stroke-opacity": 0.35, visibility: "hidden" });
    svg.appendChild(cross);
    var dots = series.map(function (se) { var c = s("circle", { r: 4, fill: se.color, "stroke-width": 2, visibility: "hidden" }); c.style.stroke = "var(--surface-1)"; svg.appendChild(c); return c; });
    var hit = s("rect", { x: PAD.l, y: PAD.t, width: iw, height: ih, fill: "transparent" });
    hit.addEventListener("mousemove", function (ev) {
      var rect = svg.getBoundingClientRect(), k = rect.width / W;
      var x = (ev.clientX - rect.left) / k;
      var i = n <= 1 ? 0 : Math.round(((x - PAD.l) / iw) * (n - 1));
      i = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute("x1", xAt(i)); cross.setAttribute("x2", xAt(i)); cross.setAttribute("visibility", "visible");
      var topY = PAD.t + ih;
      series.forEach(function (se, k2) {
        var v = se.values[i];
        if (v === null || v === undefined) { dots[k2].setAttribute("visibility", "hidden"); return; }
        dots[k2].setAttribute("cx", xAt(i)); dots[k2].setAttribute("cy", yAt(v)); dots[k2].setAttribute("visibility", "visible");
        topY = Math.min(topY, yAt(v));
      });
      showTip(tip, box, xAt(i) * k, topY * k, tipAt(i));
    });
    hit.addEventListener("mouseleave", function () { tip.style.display = "none"; cross.setAttribute("visibility", "hidden"); dots.forEach(function (d) { d.setAttribute("visibility", "hidden"); }); });
    svg.appendChild(hit);
    box.appendChild(svg);
  }

  function color(name) { return getComputedStyle(document.body).getPropertyValue(name).trim(); }

  var TYPE_VI = { running: "Chạy bộ", trail_running: "Chạy trail", treadmill_running: "Chạy máy", track_running: "Chạy sân", walking: "Đi bộ", hiking: "Leo núi", road_biking: "Đạp xe đường", cycling: "Đạp xe", strength_training: "Tập sức mạnh", jump_rope: "Nhảy dây", badminton: "Cầu lông", lap_swimming: "Bơi", yoga: "Yoga" };
  function typeName(t) { return TYPE_VI[t] || (t ? t.replace(/_/g, " ") : "Khác"); }
  function hrvStatus(st) {
    var map = { BALANCED: ["Cân bằng", "good", "●"], UNBALANCED: ["Lệch", "warn", "▲"], LOW: ["Thấp", "bad", "▼"], POOR: ["Kém", "bad", "▼"] };
    return map[st] || [st || "–", "", ""];
  }

  function tile(label, value, sub, statusInfo) {
    var kids = [h("div", { class: "label", text: label }), h("div", { class: "value", text: value })];
    if (statusInfo && statusInfo[1]) kids.push(h("div", { class: "status " + statusInfo[1], text: statusInfo[2] + " " + statusInfo[0] }));
    if (sub) kids.push(h("div", { class: "sub", text: sub }));
    return h("div", { class: "card tile" }, kids);
  }

  function render(d) {
    var t = d.tiles, c1 = color("--series-1"), c2 = color("--series-2");
    var sync = d.lastSync ? "Đồng bộ lần cuối " + new Date(d.lastSync.finishedAt).toLocaleString("vi-VN") + (d.lastSync.status === "ok" ? "" : " (" + d.lastSync.status + ")") : "Chưa có lần đồng bộ nào";
    el("sync-line").textContent = shortDate(d.range.from) + " – " + shortDate(d.range.to) + " · " + sync;

    var tiles = el("tiles"); tiles.textContent = "";
    tiles.appendChild(tile("Chạy bộ 7 ngày", fmt(t.runKm7d) + " km", t.runs7d + " buổi"));
    tiles.appendChild(tile("Ngủ trung bình 7 ngày", hoursText(t.sleepHours7d), "mỗi đêm"));
    tiles.appendChild(tile("HRV đêm qua", t.hrvLast ? fmt(t.hrvLast.value, 0) + " ms" : "–", t.hrvLast ? "ngày " + shortDate(t.hrvLast.date) : "", t.hrvLast ? hrvStatus(t.hrvLast.status) : null));
    tiles.appendChild(tile("Body Battery", t.bodyBatteryToday ? fmt(t.bodyBatteryToday.highest, 0) + " / " + fmt(t.bodyBatteryToday.lowest, 0) : "–", t.bodyBatteryToday ? "cao / thấp, ngày " + shortDate(t.bodyBatteryToday.date) : ""));

    var wr = d.weeklyRuns;
    card(el("c-runs"), "Quãng đường chạy theo tuần (km)", null, function (box, tip) {
      barChart(box, tip, wr.map(function (w) { return { label: shortDate(w.weekStart), value: w.km, tip: ["Tuần từ " + shortDate(w.weekStart), fmt(w.km) + " km · " + w.runs + " buổi"] }; }), c1);
    }, wr.map(function (w) { return [shortDate(w.weekStart), fmt(w.km), String(w.runs)]; }), ["Tuần từ", "km", "Buổi"]);

    var sl = d.sleep;
    card(el("c-sleep"), "Giấc ngủ mỗi đêm (giờ)", null, function (box, tip) {
      lineChart(box, tip, [{ name: "Giờ ngủ", color: c1, values: sl.map(function (x) { return x.hours; }) }],
        sl.map(function (x) { return shortDate(x.date); }),
        function (i) { return [shortDate(sl[i].date), "Ngủ " + hoursText(sl[i].hours), "Điểm " + fmt(sl[i].score, 0)]; });
    }, sl.slice().reverse().map(function (x) { return [shortDate(x.date), hoursText(x.hours), fmt(x.score, 0)]; }), ["Ngày", "Giờ ngủ", "Điểm"]);

    var hv = d.hrv;
    card(el("c-hrv"), "HRV (ms)", [{ name: "Đêm qua", color: c1 }, { name: "Trung bình 7 ngày", color: c2 }], function (box, tip) {
      lineChart(box, tip, [
        { name: "Đêm qua", short: "Đêm", color: c1, values: hv.map(function (x) { return x.lastNight; }) },
        { name: "Trung bình 7 ngày", short: "TB 7 ngày", color: c2, values: hv.map(function (x) { return x.weeklyAvg; }) },
      ], hv.map(function (x) { return shortDate(x.date); }), function (i) {
        var st = hrvStatus(hv[i].status);
        return [shortDate(hv[i].date), "Đêm qua " + fmt(hv[i].lastNight, 0) + " ms", "TB 7 ngày " + fmt(hv[i].weeklyAvg, 0) + " ms", "Trạng thái: " + st[0]];
      });
    }, hv.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.lastNight, 0), fmt(x.weeklyAvg, 0), hrvStatus(x.status)[0]]; }), ["Ngày", "Đêm qua", "TB 7 ngày", "Trạng thái"]);

    var bb = d.bodyBattery;
    card(el("c-bb"), "Body Battery mỗi ngày", [{ name: "Cao nhất", color: c1 }, { name: "Thấp nhất", color: c2 }], function (box, tip) {
      lineChart(box, tip, [
        { name: "Cao nhất", short: "Cao", color: c1, values: bb.map(function (x) { return x.highest; }) },
        { name: "Thấp nhất", short: "Thấp", color: c2, values: bb.map(function (x) { return x.lowest; }) },
      ], bb.map(function (x) { return shortDate(x.date); }), function (i) {
        return [shortDate(bb[i].date), "Cao nhất " + fmt(bb[i].highest, 0), "Thấp nhất " + fmt(bb[i].lowest, 0)];
      }, 100);
    }, bb.slice().reverse().map(function (x) { return [shortDate(x.date), fmt(x.highest, 0), fmt(x.lowest, 0)]; }), ["Ngày", "Cao nhất", "Thấp nhất"]);

    var rc = el("c-recent"); rc.textContent = "";
    rc.appendChild(h("div", { class: "card-head" }, [h("h2", { text: "Hoạt động gần đây" }),
      h("span", { class: "muted", text: d.byType.map(function (x) { return typeName(x.type) + " " + x.count; }).join(" · ") })]));
    rc.appendChild(h("table", null, [
      h("thead", null, [h("tr", null, ["Ngày", "Loại", "Tên", "km", "Phút", "Nhịp tim TB", "Leo (m)"].map(function (c, i) { return h("th", { class: i > 2 ? "num" : "", text: c }); }))]),
      h("tbody", null, d.recent.map(function (a) {
        return h("tr", null, [shortDate(a.date), typeName(a.type), a.name || "", fmt(a.km, 2), fmt(a.durationMin, 0), fmt(a.avgHr, 0), fmt(a.elevationM, 0)]
          .map(function (c, i) { return h("td", { class: i > 2 ? "num" : "", text: c }); }));
      })),
    ]));
  }

  function showLogin(msg) {
    el("app").setAttribute("hidden", ""); el("login").removeAttribute("hidden");
    el("login-err").textContent = msg || "";
  }

  function load() {
    var token = localStorage.getItem(KEY);
    if (!token) return showLogin();
    fetch("/v1/dashboard?days=" + days, { headers: { Authorization: "Bearer " + token }, cache: "no-store" })
      .then(function (res) {
        if (res.status === 401) { localStorage.removeItem(KEY); throw new Error("Token không đúng."); }
        if (!res.ok) throw new Error("Lỗi " + res.status + " khi tải dữ liệu.");
        return res.json();
      })
      .then(function (data) { el("login").setAttribute("hidden", ""); el("app").removeAttribute("hidden"); render(data); })
      .catch(function (e) { showLogin(e.message); });
  }

  el("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    localStorage.setItem(KEY, el("token").value.trim());
    el("token").value = "";
    load();
  });
  el("logout").addEventListener("click", function () { localStorage.removeItem(KEY); showLogin(); });
  Array.prototype.forEach.call(document.querySelectorAll("[data-days]"), function (b) {
    b.addEventListener("click", function () {
      days = Number(b.getAttribute("data-days"));
      Array.prototype.forEach.call(document.querySelectorAll("[data-days]"), function (o) { o.setAttribute("aria-pressed", String(o === b)); });
      load();
    });
  });
  load();
})();
</script>
</body>
</html>
`;
