import test from "node:test";
import assert from "node:assert/strict";
import { newSeason, place, step, wanted, throwCurveball, waitAndSee, position, filled, CURVEBALLS, SEASON_DAYS } from "./season.js";
import { PRODUCTS } from "./data.js";
const none = Object.fromEntries(PRODUCTS.map(p => [p.id, 0]));

test("a supplier order lands after its lead time plus any delay", () => {
  const s = newSeason(), before = s.stock["STV-MIN"]; place(s, "STV-MIN", 100, 3);
  for (let d = 0; d < 31; d++) step(s, none);
  assert.equal(s.stock["STV-MIN"], before); step(s, none); assert.equal(s.stock["STV-MIN"], before + 100);
});
test("a build uses its parts and stops when one runs out", () => {
  const s = newSeason(), r = place(s, "TNT-2P", 490);
  assert.deepEqual(r, { qty: 237, short: "TUB-ALU" });
  assert.equal(s.stock["TUB-ALU"], 950 - 237 * 4); assert.equal(s.stock["FAB-RIP"], 5200 - 237 * 6);
});
test("only supplier orders cost money, so parts are never paid for twice", () => {
  const s = newSeason(); place(s, "HMK-1P", 10); assert.equal(s.spent, 0); place(s, "MUG-TI", 10); assert.equal(s.spent, 110);
});
test("stock never goes below zero and every unit wanted is sold or missed", () => {
  const s = newSeason(); let want = 0;
  for (let d = 0; d < SEASON_DAYS; d++) { step(s, wanted(s)); want += Object.values(s.sales.at(-1)).reduce((a, b) => a + b); assert.ok(Object.values(s.stock).every(v => v >= 0)); }
  assert.equal(s.sold + s.missed, want); assert.ok(filled(s) < 1);
});
test("the planner counts what is already ordered", () => { const s = newSeason(); place(s, "MUG-TI", 50); assert.equal(position(s, PRODUCTS).find(p => p.id === "MUG-TI").stock, 1200); });
test("port delay moves supplier orders but not builds", () => {
  const s = newSeason(); place(s, "HMK-1P", 10); place(s, "MUG-TI", 10); throwCurveball(s, CURVEBALLS[1]); assert.deepEqual(s.inbound.map(o => o.due), [5, 47]);
});
test("a viral week doubles demand, then wears off", () => {
  const a = newSeason(), b = newSeason(); throwCurveball(b, CURVEBALLS[0]);
  assert.equal(wanted(b)["TNT-2P"], 2 * wanted(a)["TNT-2P"]); a.day = b.day = 21; assert.equal(wanted(b)["TNT-2P"], wanted(a)["TNT-2P"]);
});
test("the comparison is repeatable", () => {
  const world = Array.from({ length: 60 }, (_, day) => ({ demand: wanted({ day, thrown: [] }), delay: 0, balls: [] }));
  assert.deepEqual(waitAndSee(world), waitAndSee(world));
});
