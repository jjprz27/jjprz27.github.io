// Plays the season one day at a time: customers buy, deliveries land, and only approved orders
// get placed. Pure functions apart from the season object they are given. No browser needed.
import { PRODUCTS, COMPONENTS, actualDemand } from "./data.js";

export const SEASON_DAYS = 182;
const BY_ID = Object.fromEntries([...PRODUCTS, ...COMPONENTS].map(x => [x.id, x]));

// Things that go wrong (or very right). Each one starts the day it is thrown.
export const CURVEBALLS = [
  { id: "viral", title: "A camping video goes viral", text: "Tents and hammocks sell at twice the usual rate for three weeks.", days: 21, boost: { "TNT-2P": 2, "HMK-1P": 2 } },
  { id: "port", title: "Shipments are stuck at the port", text: "Everything on its way from a supplier lands 12 days later.", slip: 12 },
  { id: "damage", title: "A storage leak ruins fabric", text: "40% of the ripstop fabric on the shelf is gone.", lose: { "FAB-RIP": 0.4 } }
];

export function newSeason() {
  const stock = Object.fromEntries(Object.values(BY_ID).map(x => [x.id, x.stock]));
  return { day: 0, stock, inbound: [], sold: 0, missed: 0, missedBy: {}, spent: 0, thrown: [], sales: [],
    past: Object.fromEntries(Object.keys(stock).map(id => [id, []])), carry: {} };
}

export const onTheWay = (s, id) => s.inbound.filter(o => o.id === id).reduce((n, o) => n + o.qty, 0);
// What the planner counts: on the shelf plus already ordered.
export const position = (s, list) => list.map(x => ({ ...x, stock: s.stock[x.id] + onTheWay(s, x.id) }));

// Places an approved order. A build uses its parts now, so it can only be as big as the parts allow.
export function place(s, id, qty, delay = 0) {
  const x = BY_ID[id];
  if (x.type === "build") {
    const limits = Object.entries(x.parts).map(([part, per]) => ({ part, max: Math.floor(s.stock[part] / per) }));
    const tight = limits.reduce((a, b) => (b.max < a.max ? b : a));
    const made = Math.min(qty, tight.max);
    if (made > 0) {
      for (const [part, per] of Object.entries(x.parts)) s.stock[part] -= made * per;
      s.inbound.push({ id, qty: made, due: s.day + x.days, build: true });
    }
    return { qty: made, short: made < qty ? tight.part : null };
  }
  s.inbound.push({ id, qty, due: s.day + x.days + delay });
  s.spent += qty * x.cost;
  return { qty, short: null };
}

// What customers want on a given day, with any curveballs thrown so far.
export function wanted(s, lift = 0) {
  return Object.fromEntries(PRODUCTS.map(p => {
    const boost = s.thrown.reduce((b, t) => (t.boost?.[p.id] && s.day < t.day + t.days ? b * t.boost[p.id] : b), 1);
    return [p.id, actualDemand(p, s.day) * (1 + lift) * boost];
  }));
}

export function step(s, demand) {
  const landed = s.inbound.filter(o => o.due <= s.day);
  for (const o of landed) s.stock[o.id] += o.qty;
  s.inbound = s.inbound.filter(o => o.due > s.day);
  const out = [], today = {};
  for (const p of PRODUCTS) {
    const total = demand[p.id] + (s.carry[p.id] || 0), units = Math.floor(total);
    s.carry[p.id] = total - units;
    const sold = Math.min(units, s.stock[p.id]);
    s.stock[p.id] -= sold; s.sold += sold; today[p.id] = units;
    if (units > sold) { s.missed += units - sold; s.missedBy[p.id] = (s.missedBy[p.id] || 0) + units - sold; out.push(p.id); }
  }
  s.sales.push(today);
  for (const id in s.past) s.past[id].push(s.stock[id]);
  s.day++;
  return { landed, out };
}

export function throwCurveball(s, ball) {
  s.thrown.push({ ...ball, day: s.day });
  if (ball.slip) for (const o of s.inbound) if (!o.build) o.due += ball.slip;
  if (ball.lose) for (const [id, share] of Object.entries(ball.lose)) s.stock[id] = Math.round(s.stock[id] * (1 - share));
}

export const filled = s => (s.sold + s.missed ? s.sold / (s.sold + s.missed) : 1);

// The comparison: the same customers, delays and curveballs, but nobody looks ahead. Something is
// reordered only once less than two weeks of it is left, judged by the last four weeks of sales.
export function waitAndSee(world) {
  const s = newSeason();
  for (const w of world) {
    for (const ball of w.balls) throwCurveball(s, ball);
    if (s.day % 7 === 0) {
      const recent = s.sales.slice(-28);
      const rate = Object.fromEntries(PRODUCTS.map(p => [p.id, recent.length ? recent.reduce((n, d) => n + d[p.id], 0) / recent.length : w.demand[p.id]]));
      for (const c of COMPONENTS) {
        const use = PRODUCTS.reduce((n, p) => n + (p.parts?.[c.id] || 0) * rate[p.id], 0);
        if (s.stock[c.id] + onTheWay(s, c.id) < use * 14) place(s, c.id, Math.ceil(use * 60 / c.pack) * c.pack, w.delay);
      }
      for (const p of PRODUCTS) if (s.stock[p.id] + onTheWay(s, p.id) < rate[p.id] * 14) place(s, p.id, Math.ceil(rate[p.id] * 6) * 10, w.delay);
    }
    step(s, w.demand);
  }
  return s;
}
