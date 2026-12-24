import test from "node:test";
import assert from "node:assert/strict";
import { lowDay, buildPlan, checkRecords, addDays, dailyDemand } from "./planner.js";
import { backtest, METHODS } from "./forecasting.js";
import { PRODUCTS, COMPONENTS, HISTORY, TOTAL, TODAY, STORE_RECORDS } from "./data.js";
const forecasts = Object.fromEntries(PRODUCTS.map(p => [p.id, METHODS.seasonalNaiveGrowth.forecast(HISTORY[p.id], 12)]));
const plan = o => buildPlan({ products: PRODUCTS, components: COMPONENTS, forecasts, today: TODAY, ...o });
const act = (items, id) => items.find(i => i.id === id).act;

test("lowDay: 100 units at 5 a day with a 10-day buffer runs low on day 11", () => assert.equal(lowDay(100, Array(60).fill(5), 10), 11));
test("lowDay: no demand never runs low", () => assert.equal(lowDay(1, Array(60).fill(0), 10), null));
test("addDays crosses month and year ends", () => assert.equal(addDays("2026-12-30", 3), "2027-01-02"));
test("a month's daily demand adds back up to its forecast", () => {
  const d = dailyDemand([{ month: "2026-04", forecast: 300 }], "2026-04-01", 40);
  assert.ok(Math.abs(d.reduce((a, b) => a + b) - 300) < 1e-9);
});
test("order date is the low date minus lead time", () => plan().filter(i => i.low !== null).forEach(i => assert.equal(i.act, i.low - i.lead)));
test("late suppliers move orders earlier, but not in-house builds", () => {
  assert.equal(act(plan({ delay: 10 }), "POL-CRB"), act(plan(), "POL-CRB") - 10);
  assert.equal(act(plan({ delay: 10 }), "TNT-2P"), act(plan(), "TNT-2P"));
});
test("higher sales never push an order later", () => { const a = plan(), b = plan({ lift: 0.3 }); a.forEach(i => assert.ok(act(b, i.id) <= (i.act ?? 1e9))); });
test("shared parts list every product that uses them", () => assert.deepEqual(plan().find(i => i.id === "FAB-RIP").users, ["TNT-2P", "TRP-UL", "PCK-38", "HMK-1P"]));
test("backtests never see the future", () => {
  const changed = TOTAL.map((h, i) => i === TOTAL.length - 1 ? { ...h, value: h.value * 5 } : h);
  const f = s => backtest(s).seasonalNaiveGrowth.points.map(p => p.forecast);
  assert.deepEqual(f(changed), f(TOTAL));
});
test("record check flags the four bad records only", () => assert.equal(checkRecords(STORE_RECORDS).filter(r => r.issue).length, 4));
