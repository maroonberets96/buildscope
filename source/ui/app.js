/* BuildScope
   Pages: Overview, Survey results, Works done, 2027 programme, Homes (with a drawer per home).
   All figures are worked out here from data/scs.json (built by scs_data.py from the survey files). */

"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const api = () => window.pywebview.api;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const num = (n) => Number(n || 0).toLocaleString("en-GB");
const gbp = (n) => "£" + Math.round(n || 0).toLocaleString("en-GB");
const gbpShort = (n) => { n = n || 0; return n >= 1e6 ? "£" + (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "m" : n >= 1e3 ? "£" + Math.round(n / 1e3) + "k" : "£" + Math.round(n); };
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0) + "%";
const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const by = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const uniq = (arr) => [...new Set(arr)];
const pref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const fmtDate = (iso) => iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

/* ---------- vocabulary ---------- */

const STATUS = {
  "Done": { label: "Done", v: "--st-done" },
  "2027 programme": { label: "In 2027 programme", v: "--st-prog" },
  "Monitor": { label: "Kept under review", v: "--st-mon" },
  "Due 2027": { label: "Rand date 2027", v: "--st-due" },
  "Not yet due": { label: "Not yet due", v: "--st-later" },
  "No works needed": { label: "No works needed", v: "--text-3" },
  "Cancelled": { label: "Order cancelled", v: "--text-3" },
  "Other": { label: "Other", v: "--text-3" },
};
const STATUS_ORDER = ["Done", "2027 programme", "Monitor", "Due 2027", "Not yet due"];
const OUTCOME = {
  "Renewed": { label: "Renewed", v: "--oc-renewed", desc: "a job order or invoice shows it was replaced" },
  "Repaired": { label: "Repaired", v: "--oc-repaired", desc: "at least one completed job order since May 2022" },
  "In use": { label: "In use, no repairs needed", v: "--oc-inuse", desc: "still working, with no repairs since the survey" },
};
const OUTCOME_ORDER = ["Renewed", "Repaired", "In use"];
const BOARD_GROUPS = ["Boilers", "Kitchens", "Bathrooms", "Windows", "Doors", "Heating systems", "Exterior, communal and other"];
// 2027 programme: what each priority covers and when (from the Board paper, Oct 2026)
const PRIORITIES = [
  { id: "1|Urgent survey items", p: "Priority 1", t: "Urgent survey items still open", d: "Cracking, damp and a boundary wall from the 2022 and 2024 surveys.", when: "Jan to Mar 2027" },
  { id: "2|Decent Homes heating", p: "Priority 2", t: "Decent Homes heating", d: "Storage heaters and boilers failing the Decent Homes standard.", when: "Jan to Mar 2027" },
  { id: "3|Fire safety", p: "Priority 3", t: "Fire safety", d: "Flat entrance doors in blocks, backed by the 2026 fire risk assessments.", when: "Apr to Sep 2027" },
  { id: "4|Failing components", p: "Priority 4", t: "Components failing repeatedly", d: "Boilers, windows, doors and radiators with repeated repairs.", when: "Apr to Sep 2027" },
  { id: "4|Kitchens and bathrooms (inspect first)", p: "Priority 4", t: "Kitchens and bathrooms", d: "Two or more repairs since the survey: inspect, then renew where needed.", when: "Apr to Dec 2027" },
  { id: "5|Cause of damp", p: "Priority 5", t: "Gutters and pipes causing damp", d: "Rainwater goods and soil pipes at homes with damp.", when: "Jan to Mar 2027" },
];
const URGENT_SOURCES = ["2022 immediate repair", "2024 HHSRS hazard"];
const sw = (v) => `<i class="sw" style="background:var(${v})"></i>`;
const stPill = (st, text) => { const s = STATUS[st] || STATUS.Other; return `<span class="pill st" style="--c:var(${s.v})">${esc(text || s.label)}</span>`; };
const ocPill = (oc) => { const o = OUTCOME[oc]; return o ? `<span class="pill st" style="--c:var(${o.v})">${esc(o.label)}</span>` : ""; };
const stripNo = (s) => String(s || "").replace(/^\d\d\s+/, "");

/* ---------- state ---------- */

let D = null;            // the snapshot
let M = null;            // worked-out figures
const S = { page: "overview", worksTab: "due", homesFilter: "all", homesScheme: "", homesQ: "", prio: "", progTab: "prog",
  dueOutcome: "", dueGroup: "", dueQ: "", urgentFilter: "all", invQ: "", voidQ: "", sorts: {}, showAll: {} };

/* ---------- figures ---------- */

function compute() {
  const items = D.items;
  const planned = items.filter((i) => i.source === "Planned renewal");
  const overdue = planned.filter((i) => i.overdue);
  const urgent = items.filter((i) => URGENT_SOURCES.includes(i.source));
  const dh = items.filter((i) => i.source === "Decent Homes failure");
  const programme = items.filter((i) => i.prio27);
  const stockByUprn = new Map(D.stock.map((s) => [s.uprn, s]));

  // homes: every Rand home and block with components, plus surveyed homes with none
  const homes = new Map();
  const addHome = (uprn, addr, scheme) => {
    if (!homes.has(uprn)) {
      const st = stockByUprn.get(uprn);
      const block = /^\s*flats\b/i.test(addr) || /Z\d*$/i.test(uprn) || /Z\d/i.test(uprn);
      homes.set(uprn, { uprn, addr, scheme, type: st ? st.type : (block ? "Block" : "Other"), block, items: [], urgent: [], invoices: [], voids: [] });
    }
    return homes.get(uprn);
  };
  for (const i of planned) addHome(i.uprn, i.addr, i.scheme).items.push(i);
  for (const s of D.stock) addHome(s.uprn, s.address, s.scheme);
  for (const i of items) if (i.source !== "Planned renewal" && i.home && homes.has(i.home)) homes.get(i.home).urgent.push(i);
  for (const x of D.invoices) if (x.home && homes.has(x.home)) homes.get(x.home).invoices.push(x);
  for (const x of D.voids) if (x.home && homes.has(x.home)) homes.get(x.home).voids.push(x);
  for (const h of homes.values()) {
    h.cost = sum(h.items, (i) => i.cost);
    h.overdue = h.items.filter((i) => i.overdue);
    h.renewed = h.overdue.filter((i) => i.outcome === "Renewed").length;
    h.prog = h.items.filter((i) => i.prio27).length + h.urgent.filter((i) => i.prio27).length;
    h.urgentOpen = h.urgent.filter((i) => ["2027 programme", "Other"].includes(i.status) && i.source !== "Renewal not in Rand data" && i.source !== "Cancelled renewal order").length;
    h.urgentAll = h.urgent.filter((i) => URGENT_SOURCES.includes(i.source) || i.source === "Decent Homes failure").length;
    h.spend = sum(h.invoices, (x) => x.amount);
  }
  const rep = D.report;
  const pos = (D.files.master.name.match(/(\d{1,2} \w{3} \d{4})/) || [])[1] || "";
  const kept = overdue.filter((i) => i.outcome !== "Renewed" && !i.prio27);
  M = { items, planned, overdue, urgent, dh, programme, homes, rep, pos, kept,
    due2027: planned.filter((i) => i.status === "Due 2027"),
    specialist: planned.filter((i) => /specialist/i.test(i.pos)),
    notInRand: items.filter((i) => i.source === "Renewal not in Rand data"),
    cancelled: items.filter((i) => i.source === "Cancelled renewal order"),
    pyramid: { permanent: D.pyramid.filter((p) => p.group === "Permanent").length, hostel: D.pyramid.filter((p) => p.group === "Hostel").length },
  };
}

const isDone = (i) => i.status === "Done" || i.status === "No works needed";

/* ---------- tooltip ---------- */

const tip = () => $("#tip");
function showTip(e, html) { const t = tip(); t.innerHTML = html; t.style.display = "block"; moveTip(e); }
function moveTip(e) {
  const t = tip(), w = t.offsetWidth, h = t.offsetHeight;
  let x = e.clientX + 16, y = e.clientY + 16;
  if (x + w > innerWidth - 8) x = e.clientX - w - 16;
  if (y + h > innerHeight - 8) y = e.clientY - h - 16;
  t.style.left = x + "px"; t.style.top = y + "px";
}
const hideTip = () => { tip().style.display = "none"; };
function tipRows(title, rows, total) {
  return `<b>${esc(title)}</b>` + rows.map((r) => `<div class="tr"><span>${r.v ? sw(r.v) : ""}${esc(r.label)}</span><span>${esc(r.value)}</span></div>`).join("")
    + (total ? `<div class="tr tot"><span>Total</span><span>${esc(total)}</span></div>` : "");
}

/* ---------- charts (plain SVG) ---------- */

const NS = "http://www.w3.org/2000/svg";
function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
// a bar with only its data end rounded
function barPath(x, y, w, h, dir, round) {
  if (w <= 0 || h <= 0) return "";
  const r = round ? Math.min(4, dir === "up" ? w / 2 : h / 2, dir === "up" ? h : w) : 0;
  if (dir === "up") return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
const legendHtml = (series) => `<div class="legend">${series.map((s) => `<span>${sw(s.v)}${esc(s.label)}</span>`).join("")}</div>`;

/* columns: [{label, values: [..per series], tip}] ; series: [{label, v}] */
function columnChart(host, columns, series, opts = {}) {
  host.innerHTML = "";
  const W = Math.max(320, host.clientWidth || 600), H = opts.height || 260, L = opts.left ?? 58, R = 8, T = 18, B = 34;
  const totals = columns.map((c) => sum(c.values));
  const max = niceMax(Math.max(...totals, 0));
  const sy = (v) => T + (H - T - B) * (1 - v / max);
  const fmt = opts.fmt || gbpShort;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": opts.aria || "chart" }, host);
  for (let i = 0; i <= 4; i++) {
    const v = (max * i) / 4, y = sy(v);
    el("line", { x1: L, x2: W - R, y1: y, y2: y, stroke: css(i ? "--grid-line" : "--axis-line") }, svg);
    el("text", { x: L - 8, y: y + 4, "text-anchor": "end" }, svg).textContent = fmt(v);
  }
  const step = (W - L - R) / columns.length, bw = Math.min(opts.barMax || 64, step * 0.62);
  columns.forEach((c, ci) => {
    const x = L + ci * step + (step - bw) / 2;
    let acc = 0;
    const segs = c.values.map((v, si) => ({ v, si })).filter((s) => s.v > 0);
    segs.forEach((s, k) => {
      const yTop = sy(acc + s.v), yBot = sy(acc), h = yBot - yTop - (k ? 2 : 0);
      if (h > 0.4) el("path", { d: barPath(x, yTop, bw, h, "up", k === segs.length - 1), fill: css(series[s.si].v) }, svg);
      acc += s.v;
    });
    if (opts.showTotals !== false && totals[ci] > 0)
      el("text", { x: x + bw / 2, y: sy(totals[ci]) - 6, "text-anchor": "middle", class: "val" }, svg).textContent = fmt(totals[ci]);
    const lab = el("text", { x: x + bw / 2, y: H - 14, "text-anchor": "middle", class: "lbl" }, svg);
    lab.textContent = c.label;
    if (c.sub) el("text", { x: x + bw / 2, y: H - 1, "text-anchor": "middle" }, svg).textContent = c.sub;
    const hit = el("rect", { x: L + ci * step, y: T, width: step, height: H - T - B, fill: "transparent", class: "hit" + (opts.onClick ? " click" : "") }, svg);
    hit.addEventListener("mousemove", (e) => showTip(e, c.tip || tipRows(c.label, series.map((s, si) => ({ label: s.label, v: s.v, value: fmt(c.values[si]) })), series.length > 1 ? fmt(totals[ci]) : "")));
    hit.addEventListener("mouseleave", hideTip);
    if (opts.onClick) hit.addEventListener("click", () => opts.onClick(c));
  });
}

/* rows: [{label, values: [...], tip, key}] horizontal stacked bars */
function barChart(host, rows, series, opts = {}) {
  host.innerHTML = "";
  if (!rows.length) { host.innerHTML = `<p class="muted small">Nothing to show.</p>`; return; }
  const W = Math.max(320, host.clientWidth || 600), LW = opts.labelW || 170, RW = opts.valueW || 110;
  const rowH = opts.rowH || 28, bh = opts.bh || 14, H = rows.length * rowH + 2;
  const totals = rows.map((r) => sum(r.values)), max = opts.max || Math.max(...totals, 1);
  const fmt = opts.fmt || gbpShort;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": opts.aria || "bar chart" }, host);
  const sx = (v) => ((W - LW - RW) * v) / max;
  rows.forEach((r, ri) => {
    const y = ri * rowH + (rowH - bh) / 2;
    const t = el("text", { x: LW - 10, y: y + bh / 2 + 4, "text-anchor": "end", class: "lbl" }, svg);
    t.textContent = r.label.length > 30 ? r.label.slice(0, 29) + "…" : r.label;
    el("rect", { x: LW, y, width: W - LW - RW, height: bh, rx: 4, fill: css("--fill-2") }, svg);
    let acc = 0;
    const segs = r.values.map((v, si) => ({ v, si })).filter((s) => s.v > 0);
    segs.forEach((s, k) => {
      const x = LW + sx(acc) + (k ? 2 : 0), w = sx(s.v) - (k ? 2 : 0);
      if (w > 0.4) el("path", { d: barPath(x, y, w, bh, "right", k === segs.length - 1), fill: css(series[s.si].v) }, svg);
      acc += s.v;
    });
    el("text", { x: LW + sx(acc) + 8, y: y + bh / 2 + 4, class: "val" }, svg).textContent = opts.valueText ? opts.valueText(r, totals[ri]) : fmt(totals[ri]);
    const hit = el("rect", { x: 0, y: ri * rowH, width: W, height: rowH, fill: "transparent", class: "hit" + (opts.onClick ? " click" : "") }, svg);
    hit.addEventListener("mousemove", (e) => showTip(e, r.tip || tipRows(r.label, series.map((s, si) => ({ label: s.label, v: s.v, value: fmt(r.values[si]) })), series.length > 1 ? fmt(totals[ri]) : "")));
    hit.addEventListener("mouseleave", hideTip);
    if (opts.onClick) hit.addEventListener("click", () => opts.onClick(r));
  });
}

/* ---------- tables ---------- */

/* cols: [{k, t, r (right), w, fmt(row), sort(row)}] */
function table(id, cols, rows, opts = {}) {
  const st = S.sorts[id] || opts.sort || null;
  let list = rows;
  if (st) {
    const col = cols.find((c) => c.k === st.k);
    const key = col && col.sort ? col.sort : (r) => r[st.k];
    list = [...rows].sort((a, b) => {
      const x = key(a), y = key(b);
      if (x == null || x === "") return 1; if (y == null || y === "") return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-GB", { numeric: true })) * st.dir;
    });
  }
  const limit = S.showAll[id] ? Infinity : (opts.limit || 150);
  const shown = list.slice(0, limit);
  const head = cols.map((c) => `<th data-sort="${c.k}" class="${c.r ? "r" : ""}" ${c.w ? `style="width:${c.w}"` : ""}>${esc(c.t)}${st && st.k === c.k ? `<span class="arrow">${st.dir > 0 ? "▲" : "▼"}</span>` : ""}</th>`).join("");
  const body = shown.map((r, i) => `<tr class="${opts.onRow ? "click" : ""}" data-i="${i}">${cols.map((c) => `<td class="${c.r ? "r num nowrap" : ""} ${c.cls || ""}">${c.fmt ? c.fmt(r) : esc(r[c.k])}</td>`).join("")}</tr>`).join("")
    || `<tr><td colspan="${cols.length}" class="muted" style="padding:28px;text-align:center">Nothing matches.</td></tr>`;
  const foot = opts.foot ? `<tfoot><tr>${opts.foot.map((f, i) => `<td class="${cols[i] && cols[i].r ? "r num nowrap" : ""}">${f}</td>`).join("")}</tr></tfoot>` : "";
  const more = list.length > (opts.limit || 150) ? `<div class="more-row"><button class="link" data-more="${id}">${S.showAll[id] ? "Show fewer" : `Show all ${num(list.length)}`}</button></div>` : "";
  const html = `<div class="scroll ${opts.tall ? "tall" : ""}"><table class="grid" id="${id}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>${more}`;
  return { html, wire: (root) => {
    const t = $("#" + id, root);
    if (!t) return;
    $$("th[data-sort]", t).forEach((th) => th.onclick = () => {
      const k = th.dataset.sort, cur = S.sorts[id] || opts.sort;
      const col = cols.find((c) => c.k === k);
      S.sorts[id] = { k, dir: cur && cur.k === k ? -cur.dir : (col.r ? -1 : 1) };
      rerender();
    });
    if (opts.onRow) $$("tbody tr.click", t).forEach((tr) => tr.onclick = () => opts.onRow(shown[+tr.dataset.i]));
    const m = $(`[data-more="${id}"]`, root);
    if (m) m.onclick = () => { S.showAll[id] = !S.showAll[id]; rerender(); };
  } };
}

const evidenceCell = (i) => i.evidence ? esc(i.evidence) : `<span class="muted">${i.repairs != null ? `${i.repairs} repair${i.repairs === 1 ? "" : "s"} since 2022` : "–"}</span>`;
const dueCell = (i) => i.due ? `${i.due}${i.due22 && i.due22 !== i.due ? `<div class="t-sub">2022 survey: ${i.due22}</div>` : ""}` : (i.due22 || "–");
const homeLink = (i, text) => i.home && M.homes.has(i.home) ? `<button class="link" data-home="${esc(i.home)}">${esc(text || i.addr)}</button>` : esc(text || i.addr);
function wireHomeLinks(root) { $$("[data-home]", root).forEach((b) => b.onclick = (e) => { e.stopPropagation(); openHome(b.dataset.home); }); }

/* ---------- page shell ---------- */

function head(eyebrow, title, sub, actions = "") {
  return `<div class="page-head"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${actions ? `<div class="actions no-print">${actions}</div>` : ""}</div>`;
}
function section(title, note = "", actions = "", n = "") {
  return `<div class="section-title">${n ? `<span class="num-badge">${n}</span>` : ""}<h2>${title}</h2>${note ? `<span class="note">${note}</span>` : ""}${actions ? `<div class="actions no-print">${actions}</div>` : ""}</div>`;
}
function kpi({ label, value, foot, icon = "", color = "", page, small }) {
  const tag = page ? "button" : "div";
  return `<${tag} class="kpi" ${page ? `data-go="${page}"` : ""}><div class="kpi-label">${icon ? `<span class="kpi-icon ${color}">${icon}</span>` : ""}${label}</div>
    <div class="kpi-value ${small ? "md" : ""}">${value}</div>${foot ? `<div class="kpi-foot">${foot}</div>` : ""}</${tag}>`;
}
const ICON = {
  home: `<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z"/></svg>`,
  pound: `<svg viewBox="0 0 24 24"><path d="M17 20H7c1.5-1 2.5-3 2.5-5V8a3.5 3.5 0 0 1 6.5-1.8M6 13h8"/></svg>`,
  alert: `<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>`,
  check: `<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>`,
  leaf: `<svg viewBox="0 0 24 24"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10Z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/></svg>`,
  tool: `<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4Z"/></svg>`,
  cal: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
  eye: `<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  key: `<svg viewBox="0 0 24 24"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/></svg>`,
  info: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
};
function wireGo(root) { $$("[data-go]", root).forEach((b) => b.onclick = () => { const [p, tab] = b.dataset.go.split(":"); if (tab) S.worksTab = tab; showPage(p); }); }

function showPage(p) {
  S.page = p;
  $$(".nav-item[data-page]").forEach((b) => b.classList.toggle("active", b.dataset.page === p));
  $$(".page").forEach((s) => s.classList.toggle("hidden", s.id !== "page-" + p));
  rerender();
  $("#page-" + p).scrollTop = 0;
}
function rerender() {
  hideTip();
  if (!D) return;
  const host = $("#page-" + S.page);
  const keep = host.scrollTop;
  ({ overview: renderOverview, survey: renderSurvey, works: renderWorks, programme: renderProgramme, homes: renderHomes })[S.page](host);
  host.scrollTop = keep;
  wireGo(host);
  wireHomeLinks(host);
}

/* ---------- shared figures ---------- */

function surveyFacts() {
  const r = M.rep, flats = D.stock.filter((s) => s.type === "Flat").length, houses = D.stock.filter((s) => s.type === "House").length;
  const res = Object.fromEntries((r.results || []).map((x) => [x.category.toLowerCase(), x]));
  const total = res.total || { y10: 0, y30: sum(D.profile.summary.filter((l) => l.label !== "TOTAL"), (l) => l.total) };
  return { r, flats, houses, total, catchup: (res["catch up repairs"] || {}).y30 || 0, schemes: (r.schemes || []).length };
}
function profileColumns() {
  const P = D.profile, base = parseInt((P.base.match(/\d{4}/) || [2025])[0], 10) + 1;
  const lines = Object.fromEntries(P.summary.map((l) => [l.label.toUpperCase(), l]));
  const cats = [
    { key: "FUTURE MAJOR WORKS", label: "Future major works", v: "--c-fmw" },
    { key: "CATCH UP", label: "Catch-up repairs", v: "--c-catch" },
    { key: "CONTINGENT MAJOR REPAIRS", label: "Contingent major repairs", v: "--c-cmr" },
    { key: "PRELIMS", label: "Preliminaries", v: "--c-prelim" },
  ].filter((c) => lines[c.key]);
  const periods = [];
  periods.push({ label: `${base}–${String(base + 4).slice(2)}`, idx: [0, 1, 2, 3, 4] });
  for (let k = 0; k < 5; k++) periods.push({ label: `${base + 5 + k * 5}–${String(base + 9 + k * 5).slice(2)}`, idx: [5 + k] });
  const cols = periods.map((p) => ({ label: p.label, values: cats.map((c) => sum(p.idx, (j) => lines[c.key].periods[j])) }));
  cols[0].sub = "years 1–5";
  return { cols, cats, base };
}
function urgentProgress() {
  const g = (src, crit) => {
    let rs = M.items.filter((i) => i.source === src);
    if (crit) rs = rs.filter((i) => i.cat.endsWith(crit));
    return { all: rs.length, done: rs.filter(isDone).length, prog: rs.filter((i) => i.status === "2027 programme").length, advice: rs.filter((i) => i.status === "No works needed").length };
  };
  return [
    { label: "2022 immediate repairs", small: "found at the 2022 survey", ...g("2022 immediate repair") },
    { label: "2024 HHSRS hazards", small: "health and safety hazards, 2024 survey", ...g("2024 HHSRS hazard") },
    { label: "Decent Homes: criterion A", small: "damp and electrical hazards", ...g("Decent Homes failure", " A") },
    { label: "Decent Homes: criterion B", small: "heating in disrepair", ...g("Decent Homes failure", " B") },
  ];
}
function progressHtml(rows) {
  return rows.map((r) => `<div class="prog"><div class="lab">${esc(r.label)}<small>${esc(r.small || "")}</small></div>
    <div class="bar" title="${r.done - r.advice} done, ${r.advice} advice only, ${r.prog} in the 2027 programme"><i style="width:${pct(r.done - r.advice, r.all)};background:var(--st-done)"></i>${r.advice ? `<i style="width:${pct(r.advice, r.all)};background:var(--text-3)"></i>` : ""}<i style="width:${pct(r.prog, r.all)};background:var(--st-prog)"></i></div>
    <div class="n"><b>${r.done - r.advice}</b> of ${r.all} done${r.advice ? ` · ${r.advice} advice only` : ""}${r.prog ? ` · ${r.prog} in 2027` : ""}</div></div>`).join("");
}
function overdueByGroup() {
  return BOARD_GROUPS.map((g) => {
    const rs = M.overdue.filter((i) => i.group === g);
    return { label: g, key: g, values: OUTCOME_ORDER.map((o) => rs.filter((i) => i.outcome === o).length), n: rs.length };
  });
}
const OC_SERIES = OUTCOME_ORDER.map((o) => ({ label: OUTCOME[o].label, v: OUTCOME[o].v }));

/* ---------- overview ---------- */

function renderOverview(host) {
  const f = surveyFacts(), r = f.r;
  const up = urgentProgress();
  const urgentAll = sum(up.slice(0, 2), (x) => x.all), urgentDone = sum(up.slice(0, 2), (x) => x.done), urgentAdvice = sum(up.slice(0, 2), (x) => x.advice);
  const dhAll = sum(up.slice(2), (x) => x.all), dhDone = sum(up.slice(2), (x) => x.done);
  const oc = Object.fromEntries(OUTCOME_ORDER.map((o) => [o, M.overdue.filter((i) => i.outcome === o).length]));
  const spend = sum(D.invoices, (x) => x.amount);
  const voidHomes = uniq(D.voids.map((v) => v.key || v.address)).length;
  const progHomes = uniq(M.programme.map((i) => i.home || i.addr)).length;
  const invYears = D.invoices.map((x) => x.date.slice(0, 4)).sort();

  host.innerHTML = `<div class="page-inner">
    ${head("Rand Associates stock condition survey", "Stock condition: what we found and what we've done",
      `Rand surveyed <b>${num(r.homes || D.stock.length)} homes</b> in ${f.schemes} schemes between ${esc(r.surveyed || "2022 and 2025")}, and their final report came in ${esc((r.title || "").replace(/^Final Report\W*/, "") || "December 2025")}.
       Every recommendation has since been checked against repair orders, void works and paid invoices. Works position as at <b>${esc(M.pos || "Oct 2026")}</b>.`)}

    <div class="story">
      <div class="card"><div class="step">1 · What the survey found</div><h3>${gbpShort(f.total.y30)} of work over 30 years</h3>
        <ul>
          <li><b>${gbpShort(f.total.y10)}</b> of it in the first 10 years, including a <b>${gbpShort(f.catchup)}</b> backlog of catch-up repairs.</li>
          <li><b>${r.dh_fail ?? "–"} homes</b> failing the Decent Homes standard, and ${r.dh_potential ?? "–"} more at risk by ${esc(r.dh_potential_by || "2030")}.</li>
          <li><b>${up[0].all}</b> repairs needed straight away (2022) and <b>${up[1].all}</b> health and safety hazards (2024).</li>
          <li>Average energy rating SAP <b>${r.sap ?? "–"}</b> (band C).</li>
        </ul>
        <button class="btn sm go" data-go="survey">Survey results</button></div>
      <div class="card"><div class="step">2 · What we've done</div><h3>Urgent and safety work is in hand</h3>
        <ul>
          <li><b>${urgentDone - urgentAdvice} of ${urgentAll}</b> urgent repairs and hazards done${urgentAdvice ? ` (and ${urgentAdvice} were advice only)` : ""}; the rest are first in the 2027 programme.</li>
          <li><b>${dhDone} of ${dhAll}</b> Decent Homes failures fixed, including all ${up[2].all} damp and electrical ones.</li>
          <li>Of the <b>${M.overdue.length}</b> components Rand listed as due by 2026: <b>${oc.Renewed}</b> renewed, <b>${oc.Repaired}</b> repaired, ${oc["In use"]} still in use with no repairs.</li>
          <li><b>${gbp(spend)}</b> paid for renewals and improvements (${D.invoices.length} invoices, ${invYears[0] || ""} to ${invYears[invYears.length - 1] || ""}); void works at <b>${voidHomes}</b> homes and rooms.</li>
        </ul>
        <button class="btn sm go" data-go="works">Works done</button></div>
      <div class="card"><div class="step">3 · What happens next</div><h3>A targeted 2027 programme</h3>
        <ul>
          <li><b>${M.programme.length} items</b> at ${progHomes} homes and blocks, to be finished by December 2027.</li>
          <li>Safety first: urgent items and Decent Homes heating Jan to Mar, fire doors Apr to Sep.</li>
          <li><b>${M.kept.length}</b> overdue components are still working: they are renewed when they fail or the home is next empty.</li>
          <li><b>${M.specialist.length}</b> items wait for a specialist survey first.</li>
        </ul>
        <button class="btn sm go" data-go="programme">2027 programme</button></div>
    </div>

    ${section("The survey's 30-year forecast", `Rand's estimate at ${esc(D.profile.base || "Dec 2025")} prices, excluding VAT, inflation and fees`, "", "1")}
    <div class="grid-2-1">
      <div class="card"><h3>Cost by period</h3><p class="card-sub">The first five years carry the catch-up backlog.</p><div id="ov-prof-leg"></div><div class="chart" id="ov-prof"></div></div>
      <div class="card"><h3>Biggest elements</h3><p class="card-sub">Future major works and catch-up repairs over 30 years.</p><div class="chart" id="ov-elem"></div></div>
    </div>

    ${section("Work done since the survey", "Checked against Pyramid repair orders, invoices and the auditors' component lists", "", "2")}
    <div class="grid-2">
      <div class="card"><h3>Urgent repairs, hazards and Decent Homes</h3><p class="card-sub">Items Rand flagged for action straight away.</p>${progressHtml(up)}
        <div class="legend" style="margin-top:12px"><span>${sw("--st-done")}Done</span><span>${sw("--text-3")}Advice only, no works</span><span>${sw("--st-prog")}In 2027 programme</span></div></div>
      <div class="card"><h3>Components Rand listed as due by 2026 (${M.overdue.length})</h3><p class="card-sub">What has happened to each one since the survey. Click a bar to see the items.</p>${legendHtml(OC_SERIES)}<div class="chart" id="ov-due"></div></div>
    </div>
    <div class="kpis k3" style="margin-top:16px">
      ${kpi({ label: "Paid for renewals and improvements", value: gbp(spend), foot: `${D.invoices.length} contractor invoices`, icon: ICON.pound, color: "green", page: "works:inv" })}
      ${kpi({ label: "Void works", value: num(voidHomes), foot: "homes and hostel rooms brought back to a lettable standard", icon: ICON.key, color: "blue", page: "works:voids" })}
      ${kpi({ label: "Renewals Rand didn't list", value: num(M.notInRand.length), foot: "done, but not in the survey data", icon: ICON.check, color: "green", page: "works:other" })}
    </div>

    ${section("What happens next", "The 2027 works programme", "", "3")}
    <div class="grid-2-1">
      <div class="card"><h3>2027 programme by priority</h3><p class="card-sub">An item goes in only if it is a safety or legal issue, a Decent Homes failure, a component needing two or more repairs since the survey, or a gutter or pipe causing damp.</p><div class="chart" id="ov-prio"></div></div>
      <div class="stack">
        ${kpi({ label: "In the 2027 programme", value: num(M.programme.length), foot: `items at ${progHomes} homes and blocks, by December 2027`, icon: ICON.cal, color: "blue", page: "programme" })}
        ${kpi({ label: "Rand dates for 2027, not programmed", value: num(M.due2027.length), foot: `${gbpShort(sum(M.due2027, (i) => i.cost))} on Rand's figures; renewed if they fail`, icon: ICON.eye, color: "orange", page: "programme" })}
      </div>
    </div>
  </div>`;

  const P = profileColumns();
  $("#ov-prof-leg").innerHTML = legendHtml(P.cats);
  columnChart($("#ov-prof"), P.cols, P.cats, { aria: "30-year cost by period", height: 270 });
  const elems = elementRows().slice(0, 8);
  barChart($("#ov-elem"), elems.map((e) => ({ label: e.label, values: [e.fmw + e.catchup] })), [{ label: "30-year cost", v: "--single" }], { labelW: 130, valueW: 60, rowH: 30, aria: "Biggest elements" });
  barChart($("#ov-due"), overdueByGroup(), OC_SERIES, { labelW: 190, valueW: 40, fmt: num, aria: "Components due by 2026",
    valueText: (r, t) => String(t), onClick: (r) => { S.worksTab = "due"; S.dueGroup = r.key; S.dueOutcome = ""; showPage("works"); } });
  const pr = PRIORITIES.map((p) => { const rs = M.programme.filter((i) => `${i.prio27}|${i.prog_label}` === p.id); return { label: `${p.p.replace("Priority ", "P")}: ${p.t}`, key: p.id, values: [rs.length], tip: tipRows(p.t, [{ label: "Items", value: rs.length }, { label: "When", value: p.when }]) }; });
  barChart($("#ov-prio"), pr, [{ label: "Items", v: "--st-prog" }], { labelW: 250, valueW: 40, fmt: num, valueText: (r, t) => String(t), aria: "2027 programme by priority",
    onClick: (r) => { S.prio = r.key; showPage("programme"); } });
}

function elementRows() {
  const P = D.profile, map = new Map();
  for (const l of P.fmw) map.set(l.label, { label: stripNo(l.label), raw: l.label, fmw: l.total, catchup: 0, periods: l.periods });
  for (const l of P.catchup) { const e = map.get(l.label) || { label: stripNo(l.label), raw: l.label, fmw: 0, periods: new Array(10).fill(0) }; e.catchup = l.total; map.set(l.label, e); }
  return [...map.values()].filter((e) => e.fmw + e.catchup > 0).sort((a, b) => (b.fmw + b.catchup) - (a.fmw + a.catchup));
}

/* ---------- survey results ---------- */

function renderSurvey(host) {
  const f = surveyFacts(), r = f.r;
  const elems = elementRows();
  const schemeRows = (r.schemes || []).map((s) => {
    const hs = [...M.homes.values()].filter((h) => h.scheme === s.name);
    const its = M.planned.filter((i) => i.scheme === s.name);
    const st = D.stock.filter((x) => x.scheme === s.name);
    return { scheme: s.name, postcode: s.postcode, homes: s.homes, flats: st.filter((x) => x.type === "Flat").length, houses: st.filter((x) => x.type === "House").length,
      comps: its.length, cost: sum(its, (i) => i.cost), overdue: its.filter((i) => i.overdue).length,
      urgent: M.urgent.filter((i) => i.scheme === s.name).length, dh: M.dh.filter((i) => i.scheme === s.name).length, nh: hs.length };
  });
  const resRows = (r.results || []).filter((x) => x.y30 > 0 && x.category !== "Total");
  const resTotal = (r.results || []).find((x) => x.category === "Total");

  host.innerHTML = `<div class="page-inner">
    ${head("What the survey found", "Survey results",
      `Rand's final report (${esc((r.title || "").replace(/^Final Report\W*/, "") || "December 2025")}) covers <b>${num(r.homes || D.stock.length)} homes</b>: ${f.flats} flats and ${f.houses} houses in ${f.schemes} schemes, surveyed between ${esc(r.surveyed || "2022 and 2025")}.
       Pyramid lists ${M.pyramid.permanent} permanent homes and ${M.pyramid.hostel} hostel rooms; the hostel rooms and a few homes were not surveyed.`)}
    <div class="kpis k5">
      ${kpi({ label: "Homes surveyed", value: num(r.homes || D.stock.length), foot: `${f.flats} flats, ${f.houses} houses, ${f.schemes} schemes`, icon: ICON.home })}
      ${kpi({ label: "30-year cost", value: gbpShort(f.total.y30), foot: `${gbpShort(f.total.y10)} in the first 10 years`, icon: ICON.pound, color: "orange" })}
      ${kpi({ label: "Catch-up repairs", value: gbpShort(f.catchup), foot: "backlog of work that was already due", icon: ICON.tool, color: "orange" })}
      ${kpi({ label: "Decent Homes", value: `${r.dh_fail ?? "–"} <small>failing</small>`, foot: `${r.dh_potential ?? "–"} more at risk by ${esc(r.dh_potential_by || "2030")}; ${gbpShort(r.dh_cost)} to put right`, icon: ICON.alert, color: "red" })}
      ${kpi({ label: "Energy efficiency", value: `SAP ${r.sap ?? "–"}`, foot: "average from the homes' EPCs (band C)", icon: ICON.leaf, color: "green" })}
    </div>

    ${section("30-year cost forecast", `${esc(D.profile.base || "")} prices; no VAT, inflation, fees or work to reach net zero`)}
    <div class="grid-2-1">
      <div class="card"><h3>Cost by five-year period</h3><p class="card-sub">Hover a bar for the split.</p><div id="sv-prof-leg"></div><div class="chart" id="sv-prof"></div></div>
      <div class="panel"><div class="panel-head"><h3>Rand's cost summary</h3></div>
        <table class="grid"><thead><tr><th>Category</th><th class="r">10 years</th><th class="r">30 years</th></tr></thead><tbody>
        ${resRows.map((x) => `<tr><td>${esc(x.category)}</td><td class="r num">${gbp(x.y10)}</td><td class="r num">${gbp(x.y30)}</td></tr>`).join("")}</tbody>
        ${resTotal ? `<tfoot><tr><td>Total</td><td class="r num">${gbp(resTotal.y10)}</td><td class="r num">${gbp(resTotal.y30)}</td></tr></tfoot>` : ""}</table>
        <p class="small muted" style="padding:0 16px 14px">Catch-up repairs: the backlog of defects seen at survey. Future major works: renewals as components reach the end of their life. Contingent: allowance for repairs not yet visible. Preliminaries: scaffolding.</p></div>
    </div>

    ${section("Cost by element", "Catch-up repairs and future major works over 30 years")}
    <div class="grid-2">
      <div class="card"><div id="sv-el-leg"></div><div class="chart" id="sv-elem"></div></div>
      <div class="panel" id="sv-el-table"></div>
    </div>

    ${section("Decent Homes", `${r.dh_fail ?? "–"} homes failing at survey; ${r.dh_potential ?? "–"} more could fail by ${esc(r.dh_potential_by || "2030")} if nothing is done`)}
    <div class="callout">${ICON.info}<div>A home fails the Decent Homes standard if it has a serious hazard (criterion A, such as damp or exposed wiring) or key parts that are old and in poor condition (criterion B, such as heating).
      The ${M.dh.length} failures below are the ones Rand recorded; the <b>Works done</b> page shows how each was fixed.</div></div>
    <div class="panel" style="margin-top:14px" id="sv-dh"></div>

    ${section("Homes surveyed by scheme", "Click a scheme to see its homes")}
    <div class="panel" id="sv-schemes"></div>
  </div>`;

  const P = profileColumns();
  $("#sv-prof-leg").innerHTML = legendHtml(P.cats);
  columnChart($("#sv-prof"), P.cols, P.cats, { aria: "30-year cost by period", height: 300 });
  const ser = [{ label: "Catch-up repairs", v: "--c-catch" }, { label: "Future major works", v: "--c-fmw" }];
  $("#sv-el-leg").innerHTML = legendHtml(ser);
  barChart($("#sv-elem"), elems.map((e) => ({ label: e.label, values: [e.catchup, e.fmw] })), ser, { labelW: 160, valueW: 64, rowH: 26, bh: 13, aria: "Cost by element" });

  const elT = table("t-elem", [
    { k: "label", t: "Element" },
    { k: "catchup", t: "Catch-up", r: 1, fmt: (e) => e.catchup ? gbp(e.catchup) : "–" },
    { k: "y5", t: "Years 1–5", r: 1, fmt: (e) => gbp(sum(e.periods.slice(0, 5))), sort: (e) => sum(e.periods.slice(0, 5)) },
    { k: "y10", t: "Years 6–10", r: 1, fmt: (e) => gbp(e.periods[5]), sort: (e) => e.periods[5] },
    { k: "y30", t: "Years 11–30", r: 1, fmt: (e) => gbp(sum(e.periods.slice(6))), sort: (e) => sum(e.periods.slice(6)) },
    { k: "total", t: "30-year total", r: 1, fmt: (e) => `<b>${gbp(e.fmw + e.catchup)}</b>`, sort: (e) => e.fmw + e.catchup },
  ], elems, { foot: ["Total", gbp(sum(elems, (e) => e.catchup)), gbp(sum(elems, (e) => sum(e.periods.slice(0, 5)))), gbp(sum(elems, (e) => e.periods[5])), gbp(sum(elems, (e) => sum(e.periods.slice(6)))), gbp(sum(elems, (e) => e.fmw + e.catchup))] });
  $("#sv-el-table").innerHTML = `<div class="panel-head"><h3>By element</h3><span class="muted">future major works by period, plus catch-up</span></div>` + elT.html;
  elT.wire($("#sv-el-table"));

  const dhT = table("t-dh", [
    { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
    { k: "work", t: "Failure" },
    { k: "cat", t: "Criterion", fmt: (i) => esc(i.cat.replace("Decent Homes crit. ", "")) },
    { k: "status", t: "Now", fmt: (i) => stPill(i.status, i.status === "Done" ? "Fixed" : null) },
    { k: "evidence", t: "How it was fixed", cls: "wrap", fmt: evidenceCell },
  ], M.dh, { sort: { k: "cat", dir: 1 } });
  $("#sv-dh").innerHTML = dhT.html; dhT.wire($("#sv-dh"));

  const scT = table("t-schemes", [
    { k: "scheme", t: "Scheme", fmt: (s) => `<span class="t-name">${esc(s.scheme)}</span><div class="t-sub">${esc(s.postcode)}</div>` },
    { k: "homes", t: "Homes", r: 1 }, { k: "flats", t: "Flats", r: 1 }, { k: "houses", t: "Houses", r: 1 },
    { k: "comps", t: "Components", r: 1, fmt: (s) => num(s.comps) },
    { k: "cost", t: "Next renewals (Rand cost)", r: 1, fmt: (s) => gbp(s.cost) },
    { k: "overdue", t: "Due by 2026", r: 1 },
    { k: "urgent", t: "Urgent items", r: 1, fmt: (s) => s.urgent || "–" },
    { k: "dh", t: "Decent Homes fails", r: 1, fmt: (s) => s.dh || "–" },
  ], schemeRows, { sort: { k: "homes", dir: -1 }, onRow: (s) => { S.homesScheme = s.scheme; S.homesFilter = "all"; S.homesQ = ""; showPage("homes"); },
    foot: ["Total", num(sum(schemeRows, (s) => s.homes)), num(sum(schemeRows, (s) => s.flats)), num(sum(schemeRows, (s) => s.houses)), num(sum(schemeRows, (s) => s.comps)), gbp(sum(schemeRows, (s) => s.cost)), num(sum(schemeRows, (s) => s.overdue)), num(sum(schemeRows, (s) => s.urgent)), num(sum(schemeRows, (s) => s.dh))] });
  $("#sv-schemes").innerHTML = scT.html; scT.wire($("#sv-schemes"));
}

/* ---------- works done ---------- */

function renderWorks(host) {
  const tabs = [
    ["due", "Components due by 2026", M.overdue.length],
    ["urgent", "Urgent repairs and hazards", M.urgent.length],
    ["dh", "Decent Homes", M.dh.length],
    ["inv", "Invoices paid", D.invoices.length],
    ["voids", "Void works", D.voids.length],
    ["other", "Other renewals", M.notInRand.length + M.cancelled.length],
  ];
  host.innerHTML = `<div class="page-inner">
    ${head("Since the survey", "Works done",
      `Every item Rand listed has been checked against Pyramid repair orders to ${esc(M.pos || "Oct 2026")}, paid contractor invoices and the component lists given to the auditors. Each item shows the job order or invoice that proves it.`)}
    <div class="tabs no-print">${tabs.map(([k, t, n]) => `<button data-tab="${k}" class="${S.worksTab === k ? "on" : ""}">${t}<span class="n">${n}</span></button>`).join("")}</div>
    <div id="works-body"></div></div>`;
  $$(".tabs button", host).forEach((b) => b.onclick = () => { S.worksTab = b.dataset.tab; rerender(); });
  const body = $("#works-body", host);
  ({ due: worksDue, urgent: worksUrgent, dh: worksDH, inv: worksInvoices, voids: worksVoids, other: worksOther })[S.worksTab](body);
}

function worksDue(body) {
  const groups = overdueByGroup();
  const tot = OUTCOME_ORDER.map((o) => M.overdue.filter((i) => i.outcome === o).length);
  let rows = M.overdue;
  if (S.dueOutcome) rows = rows.filter((i) => i.outcome === S.dueOutcome);
  if (S.dueGroup) rows = rows.filter((i) => i.group === S.dueGroup);
  if (S.dueQ) { const q = S.dueQ.toLowerCase(); rows = rows.filter((i) => [i.addr, i.work, i.cat, i.evidence, i.pos].join(" ").toLowerCase().includes(q)); }

  body.innerHTML = `
    <div class="callout">${ICON.info}<div>These are the components Rand dated <b>2026 or earlier</b> in either its 2022 survey or its 2024 forecast: ${M.overdue.length} items.
      Rand's dates come from typical lifespans, not condition, so a component past its date may still work well.
      <b>Renewed</b>: ${OUTCOME.Renewed.desc}. <b>Repaired</b>: ${OUTCOME.Repaired.desc}. <b>In use</b>: ${OUTCOME["In use"].desc}.</div></div>
    <div class="grid-2" style="margin-top:16px">
      <div class="card"><h3>By component</h3><p class="card-sub">Click a bar to filter the list below.</p>${legendHtml(OC_SERIES)}<div class="chart" id="wd-chart"></div></div>
      <div class="panel"><div class="panel-head"><h3>Position of every item due by 2026</h3></div>
        <table class="grid"><thead><tr><th>Component</th><th class="r">Items</th>${OUTCOME_ORDER.map((o) => `<th class="r">${esc(o)}</th>`).join("")}</tr></thead><tbody>
        ${groups.map((g) => `<tr class="click" data-g="${esc(g.key)}"><td>${esc(g.label)}</td><td class="r num">${g.n}</td>${g.values.map((v) => `<td class="r num">${v}</td>`).join("")}</tr>`).join("")}</tbody>
        <tfoot><tr><td>Total</td><td class="r num">${M.overdue.length}</td>${tot.map((v) => `<td class="r num">${v}</td>`).join("")}</tr></tfoot></table></div>
    </div>
    <div class="panel" style="margin-top:16px">
      <div class="panel-head"><h3>Items</h3><span class="muted">${num(rows.length)} shown</span>
        <div class="chips">${["", ...OUTCOME_ORDER].map((o) => `<button class="chip ${S.dueOutcome === o ? "on" : ""}" data-oc="${o}">${o ? `<span class="dot" style="background:var(${OUTCOME[o].v})"></span>${esc(OUTCOME[o].label)}` : "All"}</button>`).join("")}</div>
        <div class="right"><select class="select" id="wd-group"><option value="">All components</option>${BOARD_GROUPS.map((g) => `<option ${S.dueGroup === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>
        <div class="search"><input class="input" id="wd-q" placeholder="Search address, component…" value="${esc(S.dueQ)}"></div></div></div>
      <div id="wd-table"></div></div>`;
  barChart($("#wd-chart", body), groups, OC_SERIES, { labelW: 190, valueW: 40, fmt: num, valueText: (r, t) => String(t), aria: "Components due by 2026 by outcome",
    onClick: (r) => { S.dueGroup = S.dueGroup === r.key ? "" : r.key; rerender(); } });
  $$("tr[data-g]", body).forEach((tr) => tr.onclick = () => { S.dueGroup = S.dueGroup === tr.dataset.g ? "" : tr.dataset.g; rerender(); });
  $$("[data-oc]", body).forEach((b) => b.onclick = () => { S.dueOutcome = b.dataset.oc; rerender(); });
  $("#wd-group", body).onchange = (e) => { S.dueGroup = e.target.value; rerender(); };
  searchBox($("#wd-q", body), (v) => { S.dueQ = v; });
  const t = table("t-due", [
    { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
    { k: "work", t: "Component", fmt: (i) => `${esc(i.work)}<div class="t-sub">${esc(i.cat)}</div>` },
    { k: "due", t: "Rand date", r: 1, fmt: dueCell },
    { k: "cost", t: "Rand cost", r: 1, fmt: (i) => gbp(i.cost) },
    { k: "outcome", t: "Since the survey", fmt: (i) => ocPill(i.outcome) },
    { k: "pos", t: "Position now", fmt: (i) => stPill(i.status, i.pos.replace(/\s*\(.*\)$/, "") || null) },
    { k: "evidence", t: "Evidence", cls: "wrap", fmt: evidenceCell },
  ], rows, { sort: { k: "addr", dir: 1 }, tall: true });
  $("#wd-table", body).innerHTML = t.html; t.wire(body);
}

function searchBox(input, set) {
  let timer;
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { set(input.value.trim()); const pos = input.selectionStart; rerender(); const n = document.getElementById(input.id); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 200); };
}

function worksUrgent(body) {
  const up = urgentProgress().slice(0, 2);
  let rows = M.urgent;
  if (S.urgentFilter === "done") rows = rows.filter(isDone);
  if (S.urgentFilter === "open") rows = rows.filter((i) => !isDone(i));
  body.innerHTML = `
    <div class="grid-2-1"><div class="card"><h3>Progress</h3><p class="card-sub">Repairs the 2022 survey said were needed straight away, and hazards found in 2024 (HHSRS).</p>${progressHtml(up)}</div>
    <div class="card"><h3>What's left</h3><p class="card-sub">Items not yet done are in the 2027 programme, priority 1 (Jan to Mar 2027).</p>
      <ul class="small" style="margin:0;padding-left:18px;line-height:1.7">${M.urgent.filter((i) => !isDone(i)).map((i) => `<li>${homeLink(i)}: ${esc(i.work)}</li>`).join("") || "<li>Nothing outstanding.</li>"}</ul></div></div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h3>All urgent items</h3>
      <div class="chips">${[["all", "All"], ["done", "Done"], ["open", "Not yet done"]].map(([k, t]) => `<button class="chip ${S.urgentFilter === k ? "on" : ""}" data-uf="${k}">${t}</button>`).join("")}</div></div>
      <div id="wu-table"></div></div>`;
  $$("[data-uf]", body).forEach((b) => b.onclick = () => { S.urgentFilter = b.dataset.uf; rerender(); });
  const t = table("t-urgent", [
    { k: "source", t: "Found in", fmt: (i) => esc(i.source.replace(" immediate repair", " survey").replace(" HHSRS hazard", " hazards")) },
    { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
    { k: "work", t: "Issue", cls: "wrap", fmt: (i) => esc(i.work) },
    { k: "prio", t: "Priority", fmt: (i) => esc(i.prio || "–") },
    { k: "status", t: "Now", fmt: (i) => stPill(i.status, i.status === "No works needed" ? "Advice only" : null) },
    { k: "evidence", t: "Job order or invoice", cls: "wrap", fmt: evidenceCell },
  ], rows, { tall: true });
  $("#wu-table", body).innerHTML = t.html; t.wire(body);
}

function worksDH(body) {
  const up = urgentProgress().slice(2);
  body.innerHTML = `<div class="card"><h3>Decent Homes failures found by the survey</h3><p class="card-sub">Criterion A: serious hazards. Criterion B: key parts old and in poor condition.</p>${progressHtml(up)}</div>
    <div class="panel" style="margin-top:16px" id="wdh"></div>`;
  const t = table("t-dh2", [
    { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
    { k: "work", t: "Failure" },
    { k: "cat", t: "Criterion", fmt: (i) => esc(i.cat.replace("Decent Homes crit. ", "")) },
    { k: "status", t: "Now", fmt: (i) => stPill(i.status, i.status === "Done" ? "Fixed" : null) },
    { k: "evidence", t: "How it was fixed", cls: "wrap", fmt: evidenceCell },
  ], M.dh, { sort: { k: "cat", dir: 1 }, tall: true });
  $("#wdh", body).innerHTML = t.html; t.wire(body);
}

const finYear = (iso) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); const s = m >= 4 ? y : y - 1; return `${s}/${String(s + 1).slice(2)}`; };

function worksInvoices(body) {
  const inv = D.invoices;
  const fy = [...by(inv, (x) => finYear(x.date)).entries()].sort();
  const sup = [...by(inv, (x) => x.supplier).entries()].map(([k, v]) => ({ k, n: v.length, amt: sum(v, (x) => x.amount) })).sort((a, b) => b.amt - a.amt);
  let rows = inv;
  if (S.invQ) { const q = S.invQ.toLowerCase(); rows = rows.filter((x) => [x.supplier, x.property, x.work, x.invoice, x.job].join(" ").toLowerCase().includes(q)); }
  body.innerHTML = `
    <div class="kpis k3">
      ${kpi({ label: "Paid for renewals and improvements", value: gbp(sum(inv, (x) => x.amount)), foot: `${inv.length} invoices`, icon: ICON.pound, color: "green" })}
      ${kpi({ label: "Contractors", value: num(sup.length), foot: sup[0] ? `largest: ${esc(sup[0].k)} (${gbpShort(sup[0].amt)})` : "", icon: ICON.tool })}
      ${kpi({ label: "Homes with work on an invoice", value: num(uniq(inv.filter((x) => x.home).map((x) => x.home)).length), foot: "plus communal areas, blocks and hostels", icon: ICON.home, color: "blue" })}
    </div>
    <div class="grid-2" style="margin-top:16px">
      <div class="card"><h3>Paid by financial year</h3><p class="card-sub">April to March.</p><div class="chart" id="wi-fy"></div></div>
      <div class="card"><h3>By contractor</h3><p class="card-sub">Top ten by amount paid.</p><div class="chart" id="wi-sup"></div></div>
    </div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h3>Invoices</h3><span class="muted">${num(rows.length)} shown · ${gbp(sum(rows, (x) => x.amount))}</span>
      <div class="right"><div class="search"><input class="input" id="wi-q" placeholder="Search contractor, address, work…" value="${esc(S.invQ)}"></div></div></div><div id="wi-table"></div></div>`;
  columnChart($("#wi-fy", body), fy.map(([k, v]) => ({ label: k, values: [sum(v, (x) => x.amount)], sub: `${v.length} invoices` })), [{ label: "Paid", v: "--st-done" }], { aria: "Paid by financial year", height: 250, barMax: 56 });
  barChart($("#wi-sup", body), sup.slice(0, 10).map((s) => ({ label: s.k, values: [s.amt], tip: tipRows(s.k, [{ label: "Paid", value: gbp(s.amt) }, { label: "Invoices", value: s.n }]) })), [{ label: "Paid", v: "--st-done" }], { labelW: 190, valueW: 60, rowH: 26, aria: "Paid by contractor",
    onClick: (r) => { S.invQ = r.label; rerender(); } });
  searchBox($("#wi-q", body), (v) => { S.invQ = v; });
  const t = table("t-inv", [
    { k: "date", t: "Date", fmt: (x) => `<span class="nowrap">${fmtDate(x.date)}</span>` },
    { k: "supplier", t: "Contractor" },
    { k: "property", t: "Where", fmt: (x) => x.home ? `<button class="link" data-home="${esc(x.home)}">${esc(x.property)}</button>` : esc(x.property) },
    { k: "work", t: "Work", cls: "wrap" },
    { k: "invoice", t: "Invoice", fmt: (x) => `${esc(x.invoice)}${x.job ? `<div class="t-sub">Job ${esc(x.job)}</div>` : ""}` },
    { k: "amount", t: "Amount", r: 1, fmt: (x) => gbp(x.amount) },
  ], rows, { sort: { k: "date", dir: -1 }, tall: true });
  $("#wi-table", body).innerHTML = t.html; t.wire(body);
}

function worksVoids(body) {
  let rows = D.voids;
  if (S.voidQ) { const q = S.voidQ.toLowerCase(); rows = rows.filter((x) => [x.address, x.key, x.work, x.job].join(" ").toLowerCase().includes(q)); }
  const homesN = uniq(D.voids.map((v) => v.key || v.address)).length;
  const fy = [...by(D.voids.filter((v) => v.completed || v.raised), (x) => finYear(x.completed || x.raised)).entries()].sort();
  body.innerHTML = `<div class="grid-2-1"><div class="card"><h3>Void works by financial year</h3><p class="card-sub">Job orders to bring empty homes and hostel rooms back to a lettable standard, since May 2022.</p><div class="chart" id="wv-fy"></div></div>
    <div class="stack">${kpi({ label: "Void job orders", value: num(D.voids.length), foot: `${homesN} homes and hostel rooms`, icon: ICON.key, color: "blue" })}
      ${kpi({ label: "Value recorded", value: gbp(sum(D.voids, (v) => v.value)), foot: "only where the job order has a value", icon: ICON.pound })}</div></div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h3>Void job orders</h3><span class="muted">${num(rows.length)} shown</span>
      <div class="right"><div class="search"><input class="input" id="wv-q" placeholder="Search address, key…" value="${esc(S.voidQ)}"></div></div></div><div id="wv-table"></div></div>`;
  columnChart($("#wv-fy", body), fy.map(([k, v]) => ({ label: k, values: [v.length] })), [{ label: "Job orders", v: "--st-prog" }], { fmt: num, aria: "Void works by year", height: 230, barMax: 56, left: 40 });
  searchBox($("#wv-q", body), (v) => { S.voidQ = v; });
  const t = table("t-voids", [
    { k: "job", t: "Job order" },
    { k: "address", t: "Address", fmt: (x) => x.home ? `<button class="link" data-home="${esc(x.home)}">${esc(x.address)}</button>` : esc(x.address) },
    { k: "key", t: "Key" },
    { k: "work", t: "Work", cls: "wrap" },
    { k: "raised", t: "Raised", fmt: (x) => fmtDate(x.raised) },
    { k: "completed", t: "Completed", fmt: (x) => fmtDate(x.completed) },
    { k: "value", t: "Value", r: 1, fmt: (x) => x.value ? gbp(x.value) : "–" },
  ], rows, { sort: { k: "completed", dir: -1 }, tall: true });
  $("#wv-table", body).innerHTML = t.html; t.wire(body);
}

function worksOther(body) {
  body.innerHTML = `<div class="callout">${ICON.info}<div>Renewals found in Pyramid or on invoices for components Rand didn't list, and renewal orders that were raised and later cancelled.</div></div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h3>Renewals not in the Rand data</h3><span class="muted">${M.notInRand.length}</span></div><div id="wo-1"></div></div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h3>Cancelled renewal orders</h3><span class="muted">${M.cancelled.length}</span></div><div id="wo-2"></div></div>`;
  const cols = [
    { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
    { k: "work", t: "Work", cls: "wrap", fmt: (i) => esc(i.work || i.cat) },
    { k: "pstatus", t: "Pyramid" },
    { k: "evidence", t: "Job order or invoice", cls: "wrap", fmt: evidenceCell },
  ];
  const a = table("t-nir", cols, M.notInRand), b = table("t-canc", cols, M.cancelled);
  $("#wo-1", body).innerHTML = a.html; a.wire(body);
  $("#wo-2", body).innerHTML = b.html; b.wire(body);
}

/* ---------- 2027 programme ---------- */

function renderProgramme(host) {
  const P = M.programme;
  const rows = S.prio ? P.filter((i) => `${i.prio27}|${i.prog_label}` === S.prio) : P;
  const costed = P.filter((i) => i.cost > 0);
  const tabs = [["prog", "In the programme", P.length], ["due27", "Rand dates for 2027", M.due2027.length], ["kept", "Kept under review", M.kept.length], ["spec", "Specialist survey first", M.specialist.length]];
  host.innerHTML = `<div class="page-inner">
    ${head("What happens next", "2027 works programme",
      `We are not clearing the whole backlog: Rand's dates come from typical lifespans, not condition. The 2027 programme covers safety, Decent Homes and components that are failing, and is due to finish by <b>December 2027</b>. Costs will be confirmed by quotes.`)}
    <div class="prio-grid">${PRIORITIES.map((p) => { const rs = P.filter((i) => `${i.prio27}|${i.prog_label}` === p.id); return `<button class="prio ${S.prio === p.id ? "on" : ""}" data-prio="${esc(p.id)}">
      <span class="p">${p.p} · ${p.when}</span><span class="t">${esc(p.t)}</span><span class="d">${esc(p.d)}</span>
      <span class="f"><span><b>${rs.length}</b>items</span><span><b>${uniq(rs.map((i) => i.home || i.addr)).length}</b>homes</span>${sum(rs, (i) => i.cost) ? `<span><b>${gbpShort(sum(rs, (i) => i.cost))}</b>Rand cost</span>` : ""}</span></button>`; }).join("")}</div>
    <p class="small muted" style="margin:10px 2px 0">Rand cost is the survey's estimate for ${costed.length} of the ${P.length} items (${gbp(sum(costed, (i) => i.cost))}); the urgent survey items have no Rand figure. Click a priority to filter.</p>
    <div class="tabs no-print" style="margin-top:26px">${tabs.map(([k, t, n]) => `<button data-pt="${k}" class="${S.progTab === k ? "on" : ""}">${t}<span class="n">${n}</span></button>`).join("")}</div>
    <div class="panel" id="pg-table"></div></div>`;
  $$("[data-prio]", host).forEach((b) => b.onclick = () => { S.prio = S.prio === b.dataset.prio ? "" : b.dataset.prio; S.progTab = "prog"; rerender(); });
  $$("[data-pt]", host).forEach((b) => b.onclick = () => { S.progTab = b.dataset.pt; rerender(); });
  const pr = (i) => PRIORITIES.find((p) => p.id === `${i.prio27}|${i.prog_label}`);
  let t, title, note;
  if (S.progTab === "prog") {
    title = S.prio ? pr(rows[0] || {})?.t || "Items" : "All items in the programme"; note = `${rows.length} items`;
    t = table("t-prog", [
      { k: "prio27", t: "Priority", fmt: (i) => `<span class="nowrap">P${i.prio27}</span><div class="t-sub nowrap">${esc(pr(i)?.when || "")}</div>`, sort: (i) => i.prio27 + i.prog_label },
      { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
      { k: "work", t: "Work", fmt: (i) => `${esc(i.work)}<div class="t-sub">${esc(i.source === "Planned renewal" ? i.cat : i.source)}</div>` },
      { k: "cost", t: "Rand cost", r: 1, fmt: (i) => i.cost ? gbp(i.cost) : "–" },
      { k: "repairs", t: "Repairs since 2022", r: 1, fmt: (i) => i.repairs ?? "–" },
      { k: "evidence", t: "Why / history", cls: "wrap", fmt: (i) => esc(i.evidence || i.pstatus || "") },
    ], rows, { sort: { k: "prio27", dir: 1 }, tall: true, limit: 200 });
  } else if (S.progTab === "due27") {
    title = "Components Rand dates for 2027, not in the programme"; note = `${gbp(sum(M.due2027, (i) => i.cost))} on Rand's figures. Renewed if they fail or when the home is next empty.`;
    t = table("t-due27", [
      { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
      { k: "work", t: "Component", fmt: (i) => `${esc(i.work)}<div class="t-sub">${esc(i.cat)}</div>` },
      { k: "cost", t: "Rand cost", r: 1, fmt: (i) => gbp(i.cost) },
      { k: "pstatus", t: "Pyramid record" },
      { k: "repairs", t: "Repairs since 2022", r: 1, fmt: (i) => i.repairs ?? "–" },
    ], M.due2027, { sort: { k: "cost", dir: -1 }, tall: true });
  } else if (S.progTab === "kept") {
    title = "Overdue on Rand's dates, still working"; note = "One repair or none since the survey, or re-let after void works. Reviewed every quarter.";
    t = table("t-kept", [
      { k: "addr", t: "Home", fmt: (i) => homeLink(i) },
      { k: "work", t: "Component", fmt: (i) => `${esc(i.work)}<div class="t-sub">${esc(i.cat)}</div>` },
      { k: "due", t: "Rand date", r: 1, fmt: dueCell },
      { k: "cost", t: "Rand cost", r: 1, fmt: (i) => gbp(i.cost) },
      { k: "outcome", t: "Since the survey", fmt: (i) => ocPill(i.outcome) },
      { k: "pos", t: "Reason", fmt: (i) => esc(i.pos.replace(/^Monitor:\s*/, "")) },
    ], M.kept, { sort: { k: "addr", dir: 1 }, tall: true });
  } else {
    title = "Specialist survey first"; note = "Assessed by specialists in 2027 before any work is committed.";
    t = table("t-spec", [
      { k: "addr", t: "Home or block", fmt: (i) => homeLink(i) },
      { k: "work", t: "Component", fmt: (i) => `${esc(i.work)}<div class="t-sub">${esc(i.cat)}</div>` },
      { k: "cost", t: "Rand cost", r: 1, fmt: (i) => gbp(i.cost) },
      { k: "evidence", t: "History", cls: "wrap", fmt: evidenceCell },
    ], M.specialist);
  }
  $("#pg-table", host).innerHTML = `<div class="panel-head"><h3>${esc(title)}</h3><span class="muted">${esc(note)}</span>${S.prio && S.progTab === "prog" ? `<div class="right"><button class="btn sm ghost" id="pg-clear">Show all priorities</button></div>` : ""}</div>` + t.html;
  t.wire(host);
  const c = $("#pg-clear", host); if (c) c.onclick = () => { S.prio = ""; rerender(); };
}

/* ---------- homes ---------- */

function renderHomes(host) {
  const all = [...M.homes.values()];
  const schemes = uniq(all.map((h) => h.scheme)).sort();
  let rows = all;
  if (S.homesScheme) rows = rows.filter((h) => h.scheme === S.homesScheme);
  if (S.homesFilter === "homes") rows = rows.filter((h) => !h.block);
  if (S.homesFilter === "blocks") rows = rows.filter((h) => h.block);
  if (S.homesFilter === "prog") rows = rows.filter((h) => h.prog);
  if (S.homesFilter === "open") rows = rows.filter((h) => h.urgentOpen);
  if (S.homesQ) { const q = S.homesQ.toLowerCase(); rows = rows.filter((h) => [h.addr, h.uprn, h.scheme].join(" ").toLowerCase().includes(q)); }
  const chips = [["all", "All"], ["homes", "Homes"], ["blocks", "Blocks and communal"], ["prog", "With 2027 work"], ["open", "Urgent item still open"]];
  host.innerHTML = `<div class="page-inner">
    ${head("Every home and block", "Homes", "Click a home to see what the survey found there, when Rand says each part is due, and the work done since.")}
    <div class="toolbar no-print">
      <div class="chips">${chips.map(([k, t]) => `<button class="chip ${S.homesFilter === k ? "on" : ""}" data-hf="${k}">${t}</button>`).join("")}</div>
      <select class="select" id="h-scheme"><option value="">All schemes</option>${schemes.map((s) => `<option ${S.homesScheme === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
      <div class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg><input class="input" id="h-q" placeholder="Search address or UPRN" value="${esc(S.homesQ)}"></div>
    </div>
    <div class="panel" id="h-table"></div></div>`;
  $$("[data-hf]", host).forEach((b) => b.onclick = () => { S.homesFilter = b.dataset.hf; rerender(); });
  $("#h-scheme", host).onchange = (e) => { S.homesScheme = e.target.value; rerender(); };
  searchBox($("#h-q", host), (v) => { S.homesQ = v; });
  const t = table("t-homes", [
    { k: "addr", t: "Address", fmt: (h) => `<span class="t-name">${esc(h.addr.replace(/\s+London.*$/, ""))}</span><div class="t-sub">${esc(h.uprn)}</div>` },
    { k: "scheme", t: "Scheme" },
    { k: "type", t: "Type" },
    { k: "n", t: "Components", r: 1, fmt: (h) => h.items.length || "–", sort: (h) => h.items.length },
    { k: "cost", t: "Next renewals", r: 1, fmt: (h) => h.cost ? gbp(h.cost) : "–" },
    { k: "od", t: "Due by 2026", r: 1, fmt: (h) => h.overdue.length ? `${h.overdue.length}<div class="t-sub">${h.renewed} renewed</div>` : "–", sort: (h) => h.overdue.length },
    { k: "prog", t: "2027 work", r: 1, fmt: (h) => h.prog || "–" },
    { k: "ua", t: "Urgent items", r: 1, fmt: (h) => h.urgentAll ? `${h.urgentAll - h.urgentOpen} of ${h.urgentAll} done` : "–", sort: (h) => h.urgentAll },
    { k: "spend", t: "Invoices paid", r: 1, fmt: (h) => h.spend ? gbp(h.spend) : "–" },
  ], rows, { sort: { k: "addr", dir: 1 }, tall: true, limit: 400, onRow: (h) => openHome(h.uprn) });
  $("#h-table", host).innerHTML = `<div class="panel-head"><h3>${num(rows.length)} ${rows.length === 1 ? "entry" : "entries"}</h3><span class="muted">blocks hold the shared parts (roofs, communal areas, door entry)</span></div>` + t.html;
  t.wire(host);
}

/* ---------- home drawer ---------- */

function openHome(uprn) {
  const h = M.homes.get(uprn);
  if (!h) return;
  hideTip();
  const dr = $("#drawer");
  const items = [...h.items].sort((a, b) => (a.due || 9999) - (b.due || 9999) || a.cat.localeCompare(b.cat));
  const done = items.filter((i) => i.status === "Done");
  const urgent = h.urgent.filter((i) => URGENT_SOURCES.includes(i.source) || i.source === "Decent Homes failure");
  const other = h.urgent.filter((i) => !urgent.includes(i));
  const st = D.stock.find((s) => s.uprn === uprn);
  const rowsHtml = items.map((i) => `<tr><td>${esc(i.work)}<div class="t-sub">${esc(i.cat)}</div></td><td class="r num nowrap">${dueCell(i)}</td><td class="r num nowrap">${gbp(i.cost)}</td>
      <td>${stPill(i.status)}${i.outcome ? `<div class="t-sub">${esc(OUTCOME[i.outcome].label)}</div>` : ""}</td><td class="wrap">${i.evidence ? esc(i.evidence) : (i.repairs != null ? `<span class="muted">${i.repairs} repair${i.repairs === 1 ? "" : "s"} since 2022</span>` : "")}</td></tr>`).join("");
  dr.innerHTML = `<div class="drawer-head"><span class="ref">${esc(h.uprn)}</span>
      <button class="icon-btn no-print" id="dr-print" title="Print"><svg viewBox="0 0 24 24"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6Z"/></svg></button>
      <button class="icon-btn no-print" id="dr-close" title="Close (Esc)"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
    <div class="drawer-body">
      <div class="drawer-title">${esc(h.addr.replace(/\s+London\s+[A-Z0-9 ]+$/, ""))}</div>
      <div class="drawer-sub"><span>${esc(h.scheme)}</span><span>${esc(h.type)}</span>${st ? `<span>${esc(st.postcode)}</span><span>Surveyed by Rand</span>` : ""}</div>
      <div class="kpis">
        ${kpi({ label: "Components", value: num(items.length), foot: h.cost ? `${gbp(h.cost)} next renewals` : "" })}
        ${kpi({ label: "Due by 2026", value: num(h.overdue.length), foot: h.overdue.length ? `${h.renewed} renewed` : "none" })}
        ${kpi({ label: "2027 programme", value: num(h.prog), foot: h.prog ? "items planned" : "nothing planned" })}
        ${kpi({ label: "Invoices paid", value: h.spend ? gbpShort(h.spend) : "–", foot: `${h.invoices.length} invoice${h.invoices.length === 1 ? "" : "s"}, ${h.voids.length} void job${h.voids.length === 1 ? "" : "s"}` })}
      </div>
      ${urgent.length ? `<div class="section-label">Urgent items from the survey</div><div class="panel"><table class="grid"><thead><tr><th>Issue</th><th>Found in</th><th>Now</th><th>Evidence</th></tr></thead><tbody>
        ${urgent.map((i) => `<tr><td class="wrap" style="color:var(--text)">${esc(i.work)}</td><td class="nowrap">${esc(i.source.replace(" immediate repair", " survey").replace(" HHSRS hazard", " hazard").replace(" failure", ""))}</td><td>${stPill(i.status, i.status === "No works needed" ? "Advice only" : null)}</td><td class="wrap">${esc(i.evidence || i.pos)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <div class="section-label">What the survey found: each part and when Rand says it is due</div>
      ${items.length ? `<div class="panel"><table class="grid"><thead><tr><th>Component</th><th class="r">Rand date</th><th class="r">Rand cost</th><th>Now</th><th>Evidence or repairs</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>` : `<p class="muted small">Rand listed no components here.</p>`}
      ${done.length || h.invoices.length || h.voids.length || other.length ? `<div class="section-label">Work done since the survey</div>` : ""}
      ${done.length ? `<p class="small"><b>${done.length}</b> component${done.length === 1 ? "" : "s"} renewed: ${done.map((i) => esc(i.work)).join("; ")}.</p>` : ""}
      ${other.length ? `<div class="panel" style="margin-bottom:10px"><table class="grid"><thead><tr><th>Other renewals</th><th>Evidence</th></tr></thead><tbody>${other.map((i) => `<tr><td>${esc(i.work || i.cat)}<div class="t-sub">${esc(i.source)}</div></td><td class="wrap">${esc(i.evidence)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${h.invoices.length ? `<div class="panel" style="margin-bottom:10px"><table class="grid"><thead><tr><th>Date</th><th>Contractor</th><th>Work</th><th class="r">Amount</th></tr></thead><tbody>
        ${h.invoices.sort((a, b) => a.date.localeCompare(b.date)).map((x) => `<tr><td class="nowrap">${fmtDate(x.date)}</td><td>${esc(x.supplier)}</td><td class="wrap">${esc(x.work)}</td><td class="r num">${gbp(x.amount)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${h.voids.length ? `<div class="panel"><table class="grid"><thead><tr><th>Void job</th><th>Completed</th><th>Work</th></tr></thead><tbody>
        ${h.voids.map((x) => `<tr><td>${esc(x.job)}</td><td class="nowrap">${fmtDate(x.completed)}</td><td class="wrap">${esc(x.work)}</td></tr>`).join("")}</tbody></table></div>` : ""}
    </div>`;
  dr.classList.add("show"); $("#scrim").classList.add("show");
  $("#dr-close").onclick = closeDrawer;
  $("#dr-print").onclick = () => { document.body.classList.add("print-drawer"); window.print(); setTimeout(() => document.body.classList.remove("print-drawer"), 500); };
}
function closeDrawer() { $("#drawer").classList.remove("show"); $("#scrim").classList.remove("show"); }

/* ---------- export ---------- */

async function exportAll() {
  const f = surveyFacts(), r = f.r;
  const up = urgentProgress();
  const money = { money: 1, w: 14 };
  const itemCols = [{ t: "Scheme", w: 18 }, { t: "UPRN", w: 11 }, { t: "Address", w: 44 }, { t: "Component group", w: 18 }, { t: "Category", w: 16 }, { t: "Rand work", w: 34 },
    { t: "Rand date", w: 10 }, { t: "2022 survey date", w: 10 }, { t: "Rand cost", ...money }, { t: "Due by 2026", w: 10 }, { t: "Since the survey", w: 16 },
    { t: "Where it stands", w: 18 }, { t: "Position (Oct 2026)", w: 30 }, { t: "Repairs since 2022", w: 10 }, { t: "Evidence", w: 70, wrap: 1 }];
  const itemRow = (i) => [i.scheme, i.uprn, i.addr, i.group, i.cat, i.work, i.due, i.due22 && i.due22 !== i.due ? i.due22 : null, i.cost, i.overdue ? "Yes" : "", i.outcome ? OUTCOME[i.outcome].label : "",
    (STATUS[i.status] || STATUS.Other).label, i.pos, i.repairs, i.evidence];
  const P = profileColumns();
  const sheets = [
    { name: "Summary", columns: [{ t: "Measure", w: 52 }, { t: "Figure", w: 22 }, { t: "Note", w: 70 }], rows: [
      ["Homes surveyed by Rand", r.homes, `${f.flats} flats, ${f.houses} houses, ${f.schemes} schemes; surveyed ${r.surveyed || ""}`],
      ["30-year cost (Rand)", gbp(f.total.y30), `${gbp(f.total.y10)} in the first 10 years`],
      ["Catch-up repairs", gbp(f.catchup), "backlog of work already due"],
      ["Decent Homes failures at survey", r.dh_fail, `${r.dh_potential} more at risk by ${r.dh_potential_by}; ${gbp(r.dh_cost)} to put right`],
      ["Average SAP", r.sap, ""],
      ...up.map((u) => [u.label, `${u.done} of ${u.all} done`, u.prog ? `${u.prog} in the 2027 programme` : ""]),
      ...OUTCOME_ORDER.map((o) => [`Components due by 2026: ${OUTCOME[o].label}`, M.overdue.filter((i) => i.outcome === o).length, `of ${M.overdue.length}`]),
      ["Paid for renewals and improvements", gbp(sum(D.invoices, (x) => x.amount)), `${D.invoices.length} invoices`],
      ["Void works", uniq(D.voids.map((v) => v.key || v.address)).length, "homes and hostel rooms"],
      ["2027 programme", M.programme.length, "items, by December 2027"],
      ["Rand dates for 2027, not programmed", M.due2027.length, gbp(sum(M.due2027, (i) => i.cost))],
      ["Works position as at", M.pos, `Snapshot built ${D.built}`],
    ] },
    { name: "30-year profile", columns: [{ t: "Period", w: 14 }, ...P.cats.map((c) => ({ t: c.label, ...money })), { t: "Total", ...money }],
      rows: P.cols.map((c) => [c.label, ...c.values, sum(c.values)]) },
    { name: "By element", columns: [{ t: "Element", w: 26 }, { t: "Catch-up", ...money }, { t: "Years 1-5", ...money }, { t: "Years 6-10", ...money }, { t: "Years 11-30", ...money }, { t: "30-year total", ...money }],
      rows: elementRows().map((e) => [e.label, e.catchup, sum(e.periods.slice(0, 5)), e.periods[5], sum(e.periods.slice(6)), e.fmw + e.catchup]) },
    { name: "Due by 2026", columns: itemCols, rows: M.overdue.map(itemRow) },
    { name: "2027 programme", columns: [{ t: "Priority", w: 9 }, { t: "Work type", w: 30 }, { t: "When", w: 16 }, ...itemCols], rows: M.programme.map((i) => { const p = PRIORITIES.find((x) => x.id === `${i.prio27}|${i.prog_label}`); return [i.prio27, p ? p.t : i.prog_label, p ? p.when : "", ...itemRow(i)]; }) },
    { name: "Urgent and Decent Homes", columns: [{ t: "Found in", w: 22 }, { t: "Address", w: 40 }, { t: "Issue", w: 50, wrap: 1 }, { t: "Category", w: 18 }, { t: "Priority", w: 9 }, { t: "Where it stands", w: 18 }, { t: "Position", w: 30 }, { t: "Evidence", w: 70, wrap: 1 }],
      rows: [...M.urgent, ...M.dh].map((i) => [i.source, i.addr, i.work, i.cat, i.prio, (STATUS[i.status] || STATUS.Other).label, i.pos, i.evidence]) },
    { name: "Invoices paid", columns: [{ t: "Date", w: 12 }, { t: "Financial year", w: 10 }, { t: "Contractor", w: 28 }, { t: "Invoice", w: 12 }, { t: "Job order", w: 10 }, { t: "Where", w: 32 }, { t: "Work", w: 60, wrap: 1 }, { t: "Amount", ...money }],
      rows: D.invoices.map((x) => [fmtDate(x.date), finYear(x.date), x.supplier, x.invoice, x.job, x.property, x.work, x.amount]) },
    { name: "Void works", columns: [{ t: "Job order", w: 10 }, { t: "Raised", w: 12 }, { t: "Completed", w: 12 }, { t: "Key", w: 12 }, { t: "Address", w: 36 }, { t: "Work", w: 40 }, { t: "Value", ...money }],
      rows: D.voids.map((x) => [x.job, fmtDate(x.raised), fmtDate(x.completed), x.key, x.address, x.work, x.value]) },
    { name: "Homes", columns: [{ t: "UPRN", w: 11 }, { t: "Address", w: 46 }, { t: "Scheme", w: 18 }, { t: "Type", w: 9 }, { t: "Components", w: 11 }, { t: "Next renewals (Rand)", ...money }, { t: "Due by 2026", w: 11 }, { t: "Renewed", w: 10 }, { t: "2027 programme", w: 11 }, { t: "Urgent items", w: 10 }, { t: "Urgent still open", w: 10 }, { t: "Invoices paid", ...money }],
      rows: [...M.homes.values()].sort((a, b) => a.addr.localeCompare(b.addr)).map((h) => [h.uprn, h.addr, h.scheme, h.type, h.items.length, h.cost, h.overdue.length, h.renewed, h.prog, h.urgentAll, h.urgentOpen, h.spend]) },
    { name: "All components", columns: itemCols, rows: M.planned.map(itemRow) },
  ];
  const res = await api().export_xlsx(sheets, `Stock condition survey - ${new Date().toISOString().slice(0, 10)}.xlsx`);
  if (res.ok) toast(`Saved to ${res.path.split(/[\\/]/).pop()}`, false, "Open", () => api().open_path(res.path));
  else if (!res.cancelled) toast(res.error, true);
}

/* ---------- toasts, theme, startup ---------- */

function toast(text, err = false, action = "", fn = null) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.innerHTML = `${err ? ICON.alert : ICON.check}<span>${esc(text)}</span>${action ? `<button class="link">${esc(action)}</button>` : ""}`;
  if (fn) $("button", t).onclick = fn;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), 6000);
}

const THEMES = ["system", "light", "dark"];
function applyTheme(choice) {
  const dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.add("no-anim");
  root.dataset.theme = dark ? "dark" : "light";
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("no-anim")));
  $("#theme-label").textContent = `Theme: ${choice[0].toUpperCase()}${choice.slice(1)}`;
  rerender();
}

function setData(d) {
  D = d; compute();
  $("#nav-prog").textContent = M.programme.length;
  $("#nav-homes").textContent = M.homes.size;
  $("#meta").innerHTML = `Works position ${esc(M.pos)}<br>Data read ${esc(D.built.slice(0, 10).split("-").reverse().join("/"))}`;
  rerender();
}

async function refresh(choose) {
  const btn = $("#nav-refresh");
  btn.disabled = true;
  try {
    const res = await api().refresh(!!choose);
    if (res.ok) { setData(res.data); toast("Data refreshed from the survey files"); }
    else if (!res.cancelled) toast(res.error, true, "Choose folder", () => refresh(true));
  } finally { btn.disabled = false; }
}

function wireShell() {
  $$(".nav-item[data-page]").forEach((b) => b.onclick = () => showPage(b.dataset.page));
  $("#nav-export").onclick = exportAll;
  $("#nav-print").onclick = () => window.print();
  $("#nav-refresh").onclick = () => refresh(false);
  $("#nav-source").onclick = async () => { if (!(await api().open_source_folder())) toast("The survey files weren't found on this PC.", true, "Choose folder", () => refresh(true)); };
  $("#nav-theme").onclick = () => {
    const cur = pref("theme", "system"), next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    setPref("theme", next); applyTheme(next); api().set_theme(next);
  };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(pref("theme", "system")));
  $("#scrim").onclick = closeDrawer;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(rerender, 150); });
}

async function start() {
  wireShell();
  applyTheme(pref("theme", "system"));
  $("#page-overview").innerHTML = `<div class="loading">Loading…</div>`;
  const res = await api().get_data();
  if (res.ok) setData(res.data);
  else {
    $("#page-overview").innerHTML = `<div class="page-inner"><div class="empty"><h3>No survey data yet</h3><p>${esc(res.error)}</p><button class="btn primary" id="first-refresh">Read the survey files</button></div></div>`;
    $("#first-refresh").onclick = () => refresh(false);
  }
}

if (window.pywebview && window.pywebview.api) start();
else window.addEventListener("pywebviewready", start);
