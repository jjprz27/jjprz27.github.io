import { METHODS, backtest, selectMethod, forecastAhead } from "./forecasting.js";
import { buildPlan, addDays, checkRecords, toDate } from "./planner.js";
import { PRODUCTS, COMPONENTS, HISTORY, TOTAL, TODAY, STORE_RECORDS } from "./data.js";
import { newSeason, place, step, wanted, throwCurveball, waitAndSee, position, onTheWay, filled, CURVEBALLS, SEASON_DAYS } from "./season.js";

const $ = id => document.getElementById(id);
const WINDOW = 112; // days shown on the calendar
const date = iso => toDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const month = m => toDate(m + "-01").toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '");
const num = n => Math.round(n).toLocaleString("en-US"), usd = n => (n < 0 ? "-$" : "$") + num(Math.abs(n)), pct = v => (v * 100).toFixed(1) + "%";
const share = v => (v >= 1 ? "100%" : (Math.floor(v * 1000) / 10).toFixed(1) + "%"); // never rounds a miss up to 100%
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
const lower = i => i.name.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
const listed = a => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

const results = backtest(TOTAL), pick = selectMethod(results);
const LABEL = Object.fromEntries(Object.entries(METHODS).map(([k, m]) => [k, m.label.replace(" x ", " × ")]));
let method = pick.selected, forecasts, items = [], chosen = null, node = null;
let season, world, balls, warned, timer = null;
const setForecasts = () => { forecasts = Object.fromEntries(PRODUCTS.map(p => [p.id, forecastAhead(HISTORY[p.id], method).points])); };
const lift = () => +$("lift").value / 100, delay = () => +$("delay").value, buffer = () => +$("buffer").value;
const today = () => addDays(TODAY, season.day), item = id => items.find(i => i.id === id), over = () => season.day >= SEASON_DAYS;
const isDue = i => i.act !== null && i.act <= 7;

function replan() {
  items = buildPlan({ products: position(season, PRODUCTS), components: position(season, COMPONENTS), forecasts, today: today(), lift: lift(), delay: delay(), buffer: buffer() });
}
function say(text, bad = false) { $("news").textContent = text; $("news").classList.toggle("bad", bad); }
function when(i) {
  if (i.act === null) return "Nothing needed";
  const verb = i.kind === "build" ? "Start building" : "Order";
  return i.act < 0 ? `${verb} now, ${plural(-i.act, "day")} late` : i.act === 0 ? `${verb} today` : `${verb} by ${date(addDays(today(), i.act))}`;
}

// ---------- running the season ----------
function approve(id, qty) {
  const i = item(id), r = place(season, id, qty, delay()), lead = i.lead;
  if (!r.qty) return { ok: false, text: `Can't build ${lower(i)} yet. There isn't enough ${lower(item(r.short))}.` };
  const text = i.kind === "build" ? `Started building ${num(r.qty)} ${lower(i)}${r.short ? ` of ${num(qty)}, short on ${lower(item(r.short))}` : ""}. Ready ${date(addDays(today(), lead))}.`
    : `Ordered ${num(qty)} ${i.unit} of ${lower(i)}. Arrives ${date(addDays(today(), lead))}.`;
  return { ok: true, text };
}
function approveDue(limit = 7) {
  let n = 0; const stuck = [];
  for (const i of items.filter(i => i.act !== null && i.act <= limit && i.qty > 0)) { const r = approve(i.id, i.qty); if (r.ok) n++; else stuck.push(lower(i)); }
  return { n, stuck };
}
function oneDay() {
  if ($("auto").checked) { approveDue(0); replan(); }
  const demand = wanted(season, lift());
  world.push({ demand, delay: delay(), balls }); balls = [];
  const before = new Set(Object.keys(season.missedBy)), r = step(season, demand);
  replan();
  const fresh = r.out.filter(id => !before.has(id));
  if (r.landed.length) say(`${date(today())}: ${listed(r.landed.map(o => `${num(o.qty)} ${item(o.id).unit} of ${lower(item(o.id))}`))} arrived.`);
  if (fresh.length) { say(`${date(today())}: sold out of ${listed(fresh.map(id => lower(item(id))))}. Customers are leaving empty-handed.`, true); chosen = fresh[0]; }
  for (const id of [...warned]) if (!(item(id).act !== null && item(id).act <= 0)) warned.delete(id);
  return fresh;
}
function stop() { clearInterval(timer); timer = null; }
function tick() {
  const soldOut = oneDay();
  if (over()) { stop(); draw(); return finish(); }
  if (!$("auto").checked) {
    const now = items.filter(i => i.act !== null && i.act <= 0 && !warned.has(i.id));
    if (now.length) { stop(); now.forEach(i => warned.add(i.id)); chosen = now[0].id; if (!soldOut.length) say(`Paused on ${date(today())}. ${listed(now.map(i => i.name))} ${now.length === 1 ? "needs" : "need"} your OK today.`); }
  }
  draw();
}
function finish() {
  const w = waitAndSee(world), you = filled(season), them = filled(w), worst = Object.entries(season.missedBy).sort((a, b) => b[1] - a[1])[0];
  $("end").hidden = false; $("work").hidden = true;
  $("end").innerHTML = `<h2>${you >= .995 ? "You kept the shelves full" : you > them ? "You beat waiting it out" : "Waiting it out would have done better"}</h2>
    <p>Same customers, same delays, same curveballs. The second bar is what happens when nobody looks ahead and things get reordered only once they look low.</p>
    <div class="cmp"><div><span>Your season</span><span>${share(you)} of orders filled</span></div><i class="you" style="width:${you * 100}%"></i><div><span>Wait until it looks low</span><span>${share(them)} of orders filled</span></div><i style="width:${them * 100}%"></i></div>
    <p>You missed ${plural(season.missed, "sale")} and spent ${usd(season.spent)}. Waiting would have missed ${num(w.missed)} and spent ${usd(w.spent)}.${worst ? ` Your biggest miss was the ${lower(item(worst[0]))}, with ${num(worst[1])} lost.` : ""}</p>
    <button type="button" class="main" data-again>Play again</button>`;
  say("The season is over. Here's how you did.");
  $("end").scrollIntoView({ block: "center" });
}
function start() {
  stop(); season = newSeason(); world = []; balls = []; warned = new Set(); $("end").hidden = true; $("work").hidden = false;
  replan(); chosen = items[0].id; items.filter(i => i.act !== null && i.act <= 0).forEach(i => warned.add(i.id));
  say(`${item(chosen).name} is the most urgent. Approve it, then play the season.`); draw();
}

// ---------- plan page ----------
const rowEls = new Map();
function drawPlan() {
  const late = items.filter(i => i.status === "late").length, week = items.filter(i => i.status === "week").length, due = items.filter(isDue).length;
  const l = +$("lift").value;
  $("liftOut").textContent = l === 0 ? "as expected" : `${Math.abs(l)}% ${l > 0 ? "more" : "less"}`; $("delayOut").textContent = plural(delay(), "day"); $("bufferOut").textContent = plural(buffer(), "day");
  $("date").textContent = date(today()); $("left").textContent = over() ? "Season over" : `Week ${Math.floor(season.day / 7) + 1} of ${SEASON_DAYS / 7}`; $("prog").style.width = season.day / SEASON_DAYS * 100 + "%";
  $("sFilled").textContent = season.day ? share(filled(season)) : "None yet"; $("sMissed").textContent = num(season.missed); $("sMissed").classList.toggle("bad", season.missed > 0);
  $("sSpent").textContent = usd(season.spent); $("sWay").textContent = num(season.inbound.length);
  $("play").textContent = timer ? "Pause" : season.day ? "Keep playing" : "Play the season"; $("play").disabled = $("week").disabled = over(); $("ball").disabled = over() || season.thrown.length === CURVEBALLS.length;
  $("headline").textContent = late ? `${plural(late, "item")} ${late === 1 ? "is" : "are"} late${week ? `, and ${week} more ${week === 1 ? "is" : "are"} due this week` : ""}`
    : week ? `${plural(week, "item")} ${week === 1 ? "needs" : "need"} action this week` : "Nothing needs action this week";
  $("all").textContent = due ? `Approve ${due === 1 ? "the 1" : `all ${due}`} due` : "All caught up"; $("all").disabled = !due || over();
  $("axis").innerHTML = `<div>${[0, 4, 8, 12].map(w => `<span style="left:${w / 16 * 100}%">${w ? date(addDays(today(), w * 7)) : "Today"}</span>`).join("")}</div>`;
  for (const i of items) {
    let el = rowEls.get(i.id);
    if (!el) { el = document.createElement("button"); el.type = "button"; el.className = "row"; el.dataset.id = i.id; el.innerHTML = `<span><b>${i.name}</b><small></small></span><span class="track"><span class="bar ${i.kind === "build" ? "build" : "buy"}"></span></span>`; rowEls.set(i.id, el); }
    const shown = i.act !== null && i.act < WINDOW, way = onTheWay(season, i.id), text = el.querySelector("small"), bar = el.querySelector(".bar");
    el.hidden = !shown; el.setAttribute("aria-pressed", i.id === chosen);
    if (!shown) continue;
    text.className = i.status === "late" ? "late" : ""; text.textContent = when(i);
    if (way) { const e = document.createElement("em"); e.textContent = `, ${num(way)} on the way`; text.append(e); }
    const from = Math.max(0, i.act), to = Math.min(WINDOW, Math.max(from + 1, i.low));
    bar.classList.toggle("cut", i.act < 0); bar.style.left = from / WINDOW * 100 + "%"; bar.style.width = (to - from) / WINDOW * 100 + "%";
  }
  const order = items.map(i => rowEls.get(i.id));
  if (order.some((el, n) => $("rows").children[n] !== el)) { const focus = document.activeElement; $("rows").append(...order); if (order.includes(focus)) focus.focus({ preventScroll: true }); }
  const rest = items.filter(i => i.act === null || i.act >= WINDOW);
  $("more").innerHTML = rest.length ? `Nothing to do for a while: ${rest.map(i => `<button type="button" class="link inline" data-id="${i.id}">${i.name}</button>`).join(", ")}` : "";
  drawDetail();
}

let shownDetail = null, edited = false;
function drawDetail() {
  const i = item(chosen), build = i.kind === "build";
  if (shownDetail !== chosen) {
    shownDetail = chosen; edited = false;
    const link = id => `<li><button type="button" class="link" data-id="${id}">${item(id).name}</button></li>`;
    $("detail").innerHTML = `<h3>${i.name}</h3><p id="dWhen"></p><svg id="dChart" role="img"></svg><p class="note" id="dNote"></p>
      <div class="order"><label for="qty">${build ? "Build" : "Order"} how many ${i.unit}<input id="qty" type="number" min="1" step="1" inputmode="numeric"></label><button type="button" class="main" id="ok">Approve</button></div><p class="note" id="dCost"></p>
      ${i.parts ? `<b class="sub">Made from</b><ul>${Object.keys(i.parts).map(link).join("")}</ul>` : ""}${i.users ? `<b class="sub">Used in</b><ul>${i.users.map(link).join("")}</ul>` : ""}`;
  }
  $("dWhen").textContent = when(i); $("dWhen").className = i.status === "late" ? "late" : "";
  const next = season.inbound.filter(o => o.id === i.id).sort((a, b) => a.due - b.due)[0];
  $("dNote").textContent = `${num(season.stock[i.id])} ${i.unit} on the shelf. ${next ? `${num(next.qty)} more on ${date(addDays(TODAY, next.due))}.` : `It takes ${plural(i.lead, "day")} to ${build ? "build more" : "get more"}.`}`;
  if (!edited) $("qty").value = i.qty || "";
  $("ok").disabled = over(); drawCost(); stockChart(i);
}
function drawCost() {
  const i = item(chosen), q = +$("qty").value || 0;
  $("dCost").textContent = !q ? "" : i.parts ? `Uses ${listed(Object.entries(i.parts).map(([id, per]) => `${num(per * q)} ${item(id).unit} of ${lower(item(id))}`))}.` : `Costs about ${usd(q * i.cost)}.`;
}
function stockChart(i) {
  const svg = $("dChart"), W = svg.clientWidth, H = 170, T = 18, B = 22, BACK = 42;
  if (!W) return;
  const past = season.past[i.id].slice(-BACK), next = [];
  let s = season.stock[i.id];
  for (let d = 0; d < WINDOW; d++) { for (const o of season.inbound) if (o.id === i.id && Math.max(0, o.due - season.day) === d) s += o.qty; next.push(s); s = Math.max(0, s - i.demand[d]); }
  const cushion = next.map((_, d) => i.demand.slice(d, d + buffer()).reduce((a, b) => a + b, 0));
  const top = Math.max(...past, ...next, ...cushion, 1) * 1.05, x = d => (d + BACK) / (WINDOW + BACK) * W, y = v => T + (1 - v / top) * (H - T - B);
  const path = (a, from) => a.map((v, n) => `${n ? "L" : "M"}${x(from + n).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const out = next.findIndex(v => v < 1), low = out >= 0 ? `Runs out ${date(addDays(today(), out))}` : "";
  svg.innerHTML = `<line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="var(--soft)"/><line x1="${x(0)}" x2="${x(0)}" y1="${T - 4}" y2="${H - B}" stroke="var(--soft)" stroke-dasharray="2 3"/>
    <path d="${path(cushion, 0)}" fill="none" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="5 4"/>
    ${past.length > 1 ? `<path d="${path([...past, season.stock[i.id]], -past.length)}" fill="none" stroke="var(--ink)" stroke-width="2"/>` : ""}
    <path d="${path(next, 0)}" fill="none" stroke="var(--buy)" stroke-width="2.5" stroke-linejoin="round"/>
    ${out >= 0 ? `<circle cx="${x(out)}" cy="${H - B}" r="5" fill="var(--red)"/>` : ""}
    <text x="${x(0)}" y="11" text-anchor="middle">Today</text><text x="${W}" y="11" text-anchor="end">Dashed: safety cushion</text>
    <text x="${out >= 0 ? Math.max(60, Math.min(W - 60, x(out))) : W}" y="${H - 5}" text-anchor="${out >= 0 ? "middle" : "end"}"${out >= 0 ? ' style="fill:var(--red);font-weight:600"' : ""}>${low || "Next 16 weeks"}</text>`;
  svg.setAttribute("aria-label", `${i.name}: ${num(season.stock[i.id])} on the shelf today. ${low || "Does not run out in the next 16 weeks"}.`);
}

// ---------- supply map ----------
function drawMap() {
  const linked = node ? new Set([node, ...(item(node).users || []), ...Object.keys(item(node).parts || {})]) : null;
  for (const i of items) {
    const el = document.querySelector(`.node[data-node="${i.id}"]`);
    const t = el.querySelector("small"); t.textContent = when(i); t.className = i.status === "late" ? "late" : "";
    el.classList.toggle("on", i.id === node); el.classList.toggle("off", !!linked && !linked.has(i.id)); el.setAttribute("aria-pressed", i.id === node);
  }
  const n = node && item(node);
  $("mapText").innerHTML = !n ? "Pick a part to see everything that stops if it runs out. Pick a product to see what goes into it."
    : `${n.users ? `If ${lower(n)} runs out, ${n.users.length === 1 ? "one product stops" : `${n.users.length} products stop`}: ${listed(n.users.map(id => lower(item(id))))}.` : n.parts ? `One ${lower(n)} takes ${listed(Object.entries(n.parts).map(([id, per]) => `${per} ${per === 1 ? item(id).unit.replace(/s$/, "") : item(id).unit} of ${lower(item(id))}`))}.` : `${n.name} comes in finished, ${plural(n.lead, "day")} after you order it.`} <button type="button" class="link inline" data-open="${n.id}">Open it in the plan</button>`;
  const box = $("mapBox").getBoundingClientRect();
  if (!box.width) return;
  const spot = id => document.querySelector(`.node[data-node="${id}"]`).getBoundingClientRect();
  $("wires").innerHTML = PRODUCTS.filter(p => p.parts).flatMap(p => Object.keys(p.parts).map(c => {
    const a = spot(c), b = spot(p.id), x1 = a.right - box.left, y1 = a.top + a.height / 2 - box.top, x2 = b.left - box.left, y2 = b.top + b.height / 2 - box.top, m = (x1 + x2) / 2, on = node === c || node === p.id;
    return { on, d: `<path d="M${x1},${y1}C${m},${y1} ${m},${y2} ${x2},${y2}" fill="none" stroke="${on ? "var(--buy)" : "var(--soft)"}" stroke-width="${on ? 3 : 1.5}" opacity="${on ? 1 : node ? .15 : .5}"/>` };
  })).sort((a, b) => a.on - b.on).map(w => w.d).join("");
}
for (const [box, list] of [["parts", COMPONENTS], ["built", PRODUCTS.filter(p => p.parts)], ["bought", PRODUCTS.filter(p => !p.parts)]])
  for (const x of list) { const el = document.createElement("button"); el.type = "button"; el.className = "node"; el.dataset.node = x.id; el.innerHTML = `<b>${x.name}</b><small></small>`; $(box).append(el); }

// ---------- forecast page ----------
let points = [], hover = null;
function drawForecast() {
  const next = forecastAhead(TOTAL, method).points;
  points = [...TOTAL.slice(-24).map(h => ({ month: h.month, value: h.value })), ...next.map(p => ({ month: p.month, value: p.forecast, next: true }))];
  $("fcText").textContent = `Five simple methods were tested on past months. A new one only replaces the baseline if it misses by at least 10% less. "${LABEL[pick.selected]}" won, with an average miss of ${pct(results[pick.selected].overall.wape)} against ${pct(results.seasonalPace.overall.wape)} for the baseline.`;
  const max = Math.max(...Object.values(results).map(r => r.overall.wape));
  if (!$("tests").children.length) $("tests").innerHTML = Object.entries(results).sort((a, b) => a[1].overall.wape - b[1].overall.wape).map(([k, r]) =>
    `<button type="button" class="test" data-method="${k}"><span class="r"><span>${LABEL[k]}</span><span>${pct(r.overall.wape)}</span></span><i style="width:${r.overall.wape / max * 100}%"></i></button>`).join("");
  for (const el of $("tests").children) { el.classList.toggle("on", el.dataset.method === method); el.setAttribute("aria-pressed", el.dataset.method === method); }
  $("fcTable").innerHTML = `<thead><tr><th>Month</th><th class="n">Units</th><th>Type</th></tr></thead><tbody>${points.map(p => `<tr><td>${month(p.month)}</td><td class="n">${num(p.value)}</td><td>${p.next ? "Forecast" : "Sold"}</td></tr>`).join("")}</tbody>`;
  drawChart();
}
function drawChart() {
  const svg = $("chart"), W = svg.clientWidth, H = 290, L = 46, R = 10, T = 14, B = 28;
  if (!W) return;
  const gap = 1000, top = Math.ceil(Math.max(...points.map(p => p.value)) / gap) * gap;
  const x = i => L + i / (points.length - 1) * (W - L - R), y = v => T + (1 - v / top) * (H - T - B), path = (a, b) => points.slice(a, b).map((p, i) => `${i ? "L" : "M"}${x(a + i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const split = points.findIndex(p => p.next);
  let s = "";
  for (let v = 0; v <= top; v += gap) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`;
  const every = W < 480 ? 12 : 6;
  points.forEach((p, i) => { if (i % every === 0) s += `<text x="${x(i)}" y="${H - 6}" text-anchor="${i ? "middle" : "start"}">${month(p.month)}</text>`; });
  s += `<path d="${path(0, split)}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/><path d="${path(split - 1, points.length)}" fill="none" stroke="var(--buy)" stroke-width="2.5" stroke-linejoin="round"/>`;
  if (hover !== null) s += `<line x1="${x(hover)}" x2="${x(hover)}" y1="${T}" y2="${H - B}" stroke="var(--soft)"/><circle cx="${x(hover)}" cy="${y(points[hover].value)}" r="5" fill="${points[hover].next ? "var(--buy)" : "var(--ink)"}" stroke="var(--bg)" stroke-width="2"/>`;
  svg.innerHTML = s;
  const tip = $("tip"); tip.hidden = hover === null;
  if (hover !== null) { tip.textContent = `${month(points[hover].month)}: ${num(points[hover].value)} ${points[hover].next ? "forecast" : "sold"}`; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(hover) - tip.offsetWidth / 2)) + "px"; }
}

// ---------- records page ----------
const records = checkRecords(STORE_RECORDS).sort((a, b) => !!b.issue - !!a.issue), aside = new Set();
function drawRecords() {
  const total = records.reduce((s, r, i) => s + (aside.has(i) ? 0 : r.value), 0), open = records.filter((r, i) => r.issue && !aside.has(i)).length;
  $("recTitle").textContent = open ? `The system says ${usd(total)} in inventory. ${plural(open, "record")} ${open === 1 ? "looks" : "look"} wrong.` : `Cleaned up, inventory is worth ${usd(total)}`;
  const heads = ["Record", "SKU", "Quantity", "Value", "Check", "Decide"];
  $("recTable").innerHTML = `<thead><tr>${heads.map((h, i) => `<th${i === 2 || i === 3 ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${records.map((r, k) =>
    `<tr class="${aside.has(k) ? "out" : ""}">${[r.name, r.sku || "none", num(r.qty), usd(r.value), r.issue ? "⚠ " + r.issue : "✓ OK", r.issue ? `<button type="button" class="fix" data-fix="${k}" aria-label="${aside.has(k) ? "Put back" : "Set aside"} ${r.name}">${aside.has(k) ? "Put back" : "Set aside"}</button>` : ""].map((c, i) => `<td data-l="${heads[i]}" class="${i === 2 || i === 3 ? "n" : ""}${i === 4 && r.issue ? " late" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody>`;
}

// ---------- pages and events ----------
const PAGES = ["plan", "map", "forecast", "records", "about"];
let page = "plan";
function draw() { if (page === "plan") drawPlan(); if (page === "map") drawMap(); if (page === "forecast") drawForecast(); if (page === "records") drawRecords(); }
function route() {
  page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "plan";
  if (page !== "plan") stop();
  for (const p of PAGES) $("p-" + p).hidden = p !== page;
  for (const a of document.querySelectorAll(".shell nav a")) a.hash === "#" + page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  draw(); scrollTo(0, 0); requestAnimationFrame(() => scrollTo(0, 0));
}
function choose(id) { chosen = id; drawPlan(); if (matchMedia("(max-width:980px)").matches) $("detail").scrollIntoView({ block: "center" }); }

$("play").onclick = () => { if (timer) stop(); else { timer = setInterval(tick, 110); say("Customers are shopping."); } draw(); };
$("week").onclick = () => { stop(); say(""); for (let d = 0; d < 7 && !over(); d++) oneDay(); const n = items.filter(isDue).length; if (!$("news").textContent) say(n ? `A week went by. ${n === 1 ? "One item needs" : `${n} items need`} your OK.` : "A quiet week. Nothing needs you yet."); draw(); if (over()) finish(); };
$("ball").onclick = () => {
  const left = CURVEBALLS.filter(b => !season.thrown.some(t => t.id === b.id)), ball = left[Math.floor(Math.random() * left.length)];
  throwCurveball(season, ball); balls.push(ball); replan(); say(`Curveball: ${ball.title}. ${ball.text}`, true); draw();
};
$("again").onclick = start;
$("end").onclick = e => { if (e.target.closest("[data-again]")) { start(); scrollTo(0, 0); } };
$("all").onclick = () => { const r = approveDue(); replan(); edited = false; say(`Approved ${plural(r.n, "order")}.${r.stuck.length ? ` Still waiting on parts: ${listed(r.stuck)}.` : ""}`, r.stuck.length > 0); draw(); };
$("detail").onclick = e => {
  if (e.target.closest("#ok")) {
    const q = Math.floor(+$("qty").value);
    if (!(q > 0)) return say("Enter how many you want first.", true);
    const r = approve(chosen, q); replan(); edited = false; say(r.text, !r.ok); return draw();
  }
  const b = e.target.closest("[data-id]"); if (b) choose(b.dataset.id);
};
$("detail").oninput = () => { edited = true; drawCost(); };
$("rows").onclick = $("more").onclick = e => { const b = e.target.closest("[data-id]"); if (b) choose(b.dataset.id); };
$("controls").oninput = () => { replan(); draw(); };
$("controls").onsubmit = e => e.preventDefault();
$("controls").onreset = () => setTimeout(() => { replan(); draw(); });
$("p-map").onclick = e => {
  const open = e.target.closest("[data-open]"), n = e.target.closest("[data-node]");
  if (open) { chosen = open.dataset.open; location.hash = "plan"; } else if (n) { node = node === n.dataset.node ? null : n.dataset.node; drawMap(); }
};
$("tests").onclick = e => { const b = e.target.closest("[data-method]"); if (b) { method = b.dataset.method; setForecasts(); replan(); drawForecast(); } };
$("recTable").onclick = e => { const b = e.target.closest("[data-fix]"); if (!b) return; const k = +b.dataset.fix; aside.has(k) ? aside.delete(k) : aside.add(k); drawRecords(); document.querySelector(`[data-fix="${k}"]`).focus(); };
$("chart").onpointermove = $("chart").onpointerdown = e => { const r = $("chart").getBoundingClientRect(); hover = Math.max(0, Math.min(points.length - 1, Math.round((e.clientX - r.left - 46) / (r.width - 56) * (points.length - 1)))); drawChart(); };
$("chart").onpointerleave = () => { hover = null; drawChart(); };
addEventListener("hashchange", route); addEventListener("resize", draw);
setForecasts(); start(); route();
document.fonts?.ready.then(draw);
