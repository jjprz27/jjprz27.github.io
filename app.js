import { METHODS, backtest, selectMethod, forecastAhead } from "./forecasting.js";
import { buildPlan, addDays, checkRecords, toDate } from "./planner.js";
import { PRODUCTS, COMPONENTS, HISTORY, TOTAL, TODAY, STORE_RECORDS } from "./data.js";

const $ = id => document.getElementById(id);
const WINDOW = 112; // days shown on the calendar
const date = iso => toDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const month = m => toDate(m + "-01").toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '");
const num = n => Math.round(n).toLocaleString("en-US"), usd = n => (n < 0 ? "-$" : "$") + num(Math.abs(n)), pct = v => (v * 100).toFixed(1) + "%";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const results = backtest(TOTAL), pick = selectMethod(results);
let method = pick.selected, chosen = null, items = [];
const LABEL = Object.fromEntries(Object.entries(METHODS).map(([k, m]) => [k, m.label.replace(" x ", " × ")]));

function when(i) {
  if (i.act === null) return "Nothing needed";
  const verb = i.kind === "build" ? "Start building" : "Order";
  return i.act < 0 ? `${verb} now, ${plural(-i.act, "day")} late` : i.act === 0 ? `${verb} today` : `${verb} by ${date(addDays(TODAY, i.act))}`;
}

function drawPlan() {
  const lift = +$("lift").value, delay = +$("delay").value, buffer = +$("buffer").value;
  $("liftOut").textContent = lift > 0 ? `+${lift}%` : `${lift}%`; $("delayOut").textContent = plural(delay, "day"); $("bufferOut").textContent = plural(buffer, "day");
  const forecasts = Object.fromEntries(PRODUCTS.map(p => [p.id, forecastAhead(HISTORY[p.id], method).points]));
  items = buildPlan({ products: PRODUCTS, components: COMPONENTS, forecasts, today: TODAY, lift: lift / 100, delay, buffer });
  if (!items.some(i => i.id === chosen)) chosen = items[0].id;
  const late = items.filter(i => i.status === "late").length, week = items.filter(i => i.status === "week").length;
  $("headline").textContent = late ? `${plural(late, "item")} ${late === 1 ? "is" : "are"} already late${week ? `, and ${week} more ${week === 1 ? "is" : "are"} due this week` : ""}`
    : week ? `${plural(week, "item")} ${week === 1 ? "needs" : "need"} action this week` : "Nothing needs action this week";
  $("sub").textContent = `It's ${date(TODAY)}, and the summer rush is coming. This plan starts from the sales forecast and works backward to the day to order or start building, including the parts that several products share.`;
  const shown = items.filter(i => i.act !== null && i.act < WINDOW);
  $("rows").innerHTML = shown.map(i => {
    const from = Math.max(0, i.act), to = Math.min(WINDOW, Math.max(from + 1, i.low));
    return `<button type="button" class="row" data-id="${i.id}" aria-pressed="${i.id === chosen}"><span><b>${i.name}</b><small class="${i.status === "late" ? "late" : ""}">${when(i)}</small></span>
      <span class="track"><span class="bar ${i.kind === "build" ? "build" : "buy"}${i.act < 0 ? " cut" : ""}" style="left:${from / WINDOW * 100}%;width:${(to - from) / WINDOW * 100}%"></span></span></button>`;
  }).join("");
  const rest = items.filter(i => !shown.includes(i));
  $("more").textContent = rest.length ? `Not due in this window: ${rest.map(i => i.name).join(", ")}.` : "";
  drawDetail();
}

function drawDetail() {
  const i = items.find(x => x.id === chosen), link = id => { const x = items.find(y => y.id === id); return `<li><button type="button" class="link" data-id="${id}">${x.name}</button></li>`; };
  const verb = i.kind === "build" ? "Build" : "Order";
  $("detail").innerHTML = `<h3>${i.name}</h3><p class="${i.status === "late" ? "late" : ""}">${when(i)}</p>
    ${i.act === null ? "" : `<p>There are ${num(i.stock)} ${i.unit} on hand. Stock drops below the safety cushion around ${date(addDays(TODAY, i.low))}, and it takes ${plural(i.lead, "day")} to ${i.kind === "build" ? "build more" : "arrive"}.</p>
    <dl><dt>${verb} about</dt><dd>${num(i.qty)} ${i.unit}</dd><dt>Estimated cost</dt><dd>${usd(i.qty * i.cost)}</dd><dt>Covers</dt><dd>60 days</dd></dl>`}
    ${i.parts ? `<b>Made from</b><ul>${Object.keys(i.parts).map(link).join("")}</ul>` : ""}${i.users ? `<b>Used in</b><ul>${i.users.map(link).join("")}</ul>` : ""}`;
}

let points = [], hover = null;
function drawForecast() {
  const next = forecastAhead(TOTAL, method).points;
  points = [...TOTAL.slice(-24).map(h => ({ month: h.month, value: h.value })), ...next.map(p => ({ month: p.month, value: p.forecast, next: true }))];
  $("fcText").textContent = `Five simple methods were tested on past months. A new one only replaces the baseline if it misses by at least 10% less. Here, "${LABEL[pick.selected]}" won, with an average miss of ${pct(results[pick.selected].overall.wape)} against ${pct(results.seasonalPace.overall.wape)} for the baseline.`;
  const max = Math.max(...Object.values(results).map(r => r.overall.wape));
  $("tests").innerHTML = Object.entries(results).sort((a, b) => a[1].overall.wape - b[1].overall.wape).map(([k, r]) =>
    `<div class="test${k === method ? " on" : ""}"><div><span>${LABEL[k]}</span><span>${pct(r.overall.wape)}</span></div><i style="width:${r.overall.wape / max * 100}%"></i></div>`).join("");
  $("fcTable").innerHTML = `<thead><tr><th>Month</th><th class="n">Units</th><th>Type</th></tr></thead><tbody>${points.map(p => `<tr><td>${month(p.month)}</td><td class="n">${num(p.value)}</td><td>${p.next ? "Forecast" : "Sold"}</td></tr>`).join("")}</tbody>`;
  drawChart();
}
function drawChart() {
  const svg = $("chart"), W = svg.clientWidth, H = 290, L = 46, R = 10, T = 14, B = 28;
  if (!W) return;
  const step = 1000, top = Math.ceil(Math.max(...points.map(p => p.value)) / step) * step;
  const x = i => L + i / (points.length - 1) * (W - L - R), y = v => T + (1 - v / top) * (H - T - B), path = (a, b) => points.slice(a, b).map((p, i) => `${i ? "L" : "M"}${x(a + i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const split = points.findIndex(p => p.next);
  let s = "";
  for (let v = 0; v <= top; v += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`;
  const every = W < 480 ? 12 : 6;
  points.forEach((p, i) => { if (i % every === 0) s += `<text x="${x(i)}" y="${H - 6}" text-anchor="${i ? "middle" : "start"}">${month(p.month)}</text>`; });
  s += `<path d="${path(0, split)}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/><path d="${path(split - 1, points.length)}" fill="none" stroke="var(--buy)" stroke-width="2.5" stroke-linejoin="round"/>`;
  if (hover !== null) s += `<line x1="${x(hover)}" x2="${x(hover)}" y1="${T}" y2="${H - B}" stroke="var(--soft)"/><circle cx="${x(hover)}" cy="${y(points[hover].value)}" r="5" fill="${points[hover].next ? "var(--buy)" : "var(--ink)"}" stroke="var(--tint)" stroke-width="2"/>`;
  svg.innerHTML = s;
  const tip = $("tip"); tip.hidden = hover === null;
  if (hover !== null) { tip.textContent = `${month(points[hover].month)}: ${num(points[hover].value)} ${points[hover].next ? "forecast" : "sold"}`; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(hover) - tip.offsetWidth / 2)) + "px"; }
}

const records = checkRecords(STORE_RECORDS);
function drawRecords() {
  const clean = $("clean").checked, sum = r => r.reduce((s, x) => s + x.value, 0), all = sum(records), good = sum(records.filter(r => !r.issue));
  $("recTitle").textContent = clean ? `Without the flagged records, inventory is worth ${usd(good)}` : `The system says ${usd(all)} in inventory. Only ${usd(good)} of it holds up.`;
  const heads = ["Record", "SKU", "Quantity", "Value", "Check"];
  $("records").innerHTML = `<thead><tr>${heads.map((h, i) => `<th${i === 2 || i === 3 ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${[...records].sort((a, b) => !!b.issue - !!a.issue).map(r =>
    `<tr class="${r.issue && clean ? "out" : ""}">${[r.name, r.sku || "none", num(r.qty), usd(r.value), r.issue ? "⚠ " + r.issue : "✓ OK"].map((c, i) => `<td data-l="${heads[i]}" class="${i === 2 || i === 3 ? "n" : ""}${i === 4 && r.issue ? " late" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody>`;
}

$("axis").innerHTML = `<div>${[0, 4, 8, 12].map(w => `<span style="left:${w / 16 * 100}%">${w ? date(addDays(TODAY, w * 7)) : "Today"}</span>`).join("")}</div>`;
$("method").innerHTML = Object.keys(METHODS).map(k => `<option value="${k}"${k === method ? " selected" : ""}>${LABEL[k]}</option>`).join("");
$("method").onchange = e => { method = e.target.value; drawForecast(); drawPlan(); };
$("controls").oninput = drawPlan;
$("controls").onsubmit = e => e.preventDefault();
$("controls").onreset = () => setTimeout(drawPlan);
$("clean").onchange = drawRecords;
$("rows").onclick = $("detail").onclick = e => { const b = e.target.closest("[data-id]"); if (!b) return; chosen = b.dataset.id; for (const r of document.querySelectorAll(".row")) r.setAttribute("aria-pressed", r.dataset.id === chosen); drawDetail(); if (matchMedia("(max-width:980px)").matches) $("detail").scrollIntoView({ block: "center" }); };
$("chart").onpointermove = e => { const r = $("chart").getBoundingClientRect(); hover = Math.max(0, Math.min(points.length - 1, Math.round((e.clientX - r.left - 46) / (r.width - 56) * (points.length - 1)))); drawChart(); };
$("chart").onpointerleave = () => { hover = null; drawChart(); };
drawPlan(); drawForecast(); drawRecords();
const resize = new ResizeObserver(drawChart); resize.observe($("chart"));
