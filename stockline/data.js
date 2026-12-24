// Everything here is made up. "Fernway Trail Co." is not a real company, and none of these
// products, quantities, costs or lead times come from one.
import { addMonths } from "./forecasting.js";

export const COMPANY = "Fernway Trail Co.";
export const TODAY = "2026-03-02"; // The demo is frozen on this day.

// type "buy": bought finished. type "build": made in-house from components (qty per unit).
// base = average monthly units, stock = units on the shelf, days = supplier lead or build time.
export const PRODUCTS = [
  { id: "TNT-2P", name: "Two-person tent", type: "build", base: 150, stock: 235, days: 10, cost: 118, parts: { "FAB-RIP": 6, "TUB-ALU": 4, "CRD-SHK": 5, "STK-8PK": 1 } },
  { id: "TRP-UL", name: "Ultralight tarp", type: "build", base: 120, stock: 330, days: 6, cost: 46, parts: { "FAB-RIP": 4, "WEB-1IN": 2, "STK-8PK": 1 } },
  { id: "PCK-38", name: "38L day pack", type: "build", base: 105, stock: 125, days: 12, cost: 64, parts: { "FAB-RIP": 3, "WEB-1IN": 5, "BCK-SR1": 6 } },
  { id: "HMK-1P", name: "Camp hammock", type: "build", base: 170, stock: 610, days: 5, cost: 29, parts: { "FAB-RIP": 3, "WEB-1IN": 4 } },
  { id: "POL-CRB", name: "Carbon trekking poles", type: "buy", base: 140, stock: 520, days: 45, cost: 52 },
  { id: "LTN-300", name: "300-lumen lantern", type: "buy", base: 190, stock: 980, days: 30, cost: 14 },
  { id: "STV-MIN", name: "Pocket stove", type: "buy", base: 95, stock: 175, days: 28, cost: 21 },
  { id: "MUG-TI", name: "Titanium mug", type: "buy", base: 130, stock: 1150, days: 35, cost: 11 }
];

export const COMPONENTS = [
  { id: "FAB-RIP", name: "Ripstop fabric", unit: "yards", stock: 5200, days: 35, cost: 4.1, pack: 500 },
  { id: "TUB-ALU", name: "Aluminum pole tube", unit: "pieces", stock: 950, days: 42, cost: 3.6, pack: 200 },
  { id: "CRD-SHK", name: "Shock cord", unit: "yards", stock: 4100, days: 14, cost: 0.35, pack: 1000 },
  { id: "STK-8PK", name: "Stake 8-pack", unit: "sets", stock: 640, days: 21, cost: 5.2, pack: 100 },
  { id: "WEB-1IN", name: "1-inch webbing", unit: "yards", stock: 6800, days: 18, cost: 0.55, pack: 1000 },
  { id: "BCK-SR1", name: "Side-release buckle", unit: "pieces", stock: 900, days: 25, cost: 0.4, pack: 1000 }
];

// Three years of monthly units per product: a summer peak, steady growth and repeatable random noise.
const SEASON = [0.45, 0.55, 0.85, 1.15, 1.6, 1.85, 1.7, 1.25, 0.85, 0.6, 0.5, 0.65];
const FIRST = "2023-03", MONTHS = 36, GROWTH = 0.24;
const noise = seed => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
export const HISTORY = Object.fromEntries(PRODUCTS.map((p, i) => {
  const rand = noise(4021 + i * 977);
  return [p.id, Array.from({ length: MONTHS }, (_, t) => {
    const month = addMonths(FIRST, t);
    const level = p.base * (1 + GROWTH) ** ((t - MONTHS) / 12);
    return { month, value: Math.round(level * SEASON[Number(month.slice(5)) - 1] * (0.68 + rand() * 0.64)) };
  })];
}));
// What customers really do each day once the season starts. The planner never sees this ahead of time.
export function actualDemand(product, day) {
  const i = PRODUCTS.indexOf(product), date = new Date(Date.parse(TODAY + "T00:00:00Z") + day * 864e5);
  const swing = n => { const r = Math.sin(n * 127.1 + i * 311.7) * 43758.5453; return r - Math.floor(r); };
  const level = product.base * (1 + GROWTH) ** (day / 365) * SEASON[date.getUTCMonth()] / 30.4;
  const week = 0.7 + swing(Math.floor(day / 7) + 1) * 0.6, daily = 0.6 + swing(day + 500) * 0.8;
  return level * week * daily;
}
export const TOTAL = HISTORY[PRODUCTS[0].id].map((h, t) => ({ month: h.month, value: PRODUCTS.reduce((s, p) => s + HISTORY[p.id][t].value, 0) }));

// What the store system "says" is in stock, including the mistakes a real export tends to have.
export const STORE_RECORDS = [
  ...PRODUCTS.map(p => ({ sku: p.id, name: p.name, qty: p.stock, cost: p.cost })),
  { sku: "GFT-CRD", name: "Gift wrap add-on", qty: 9999, cost: 6 },
  { sku: "PCK-38-OLD", name: "38L day pack (retired color)", qty: 9999, cost: 58 },
  { sku: "", name: "Custom order, no SKU", qty: 340, cost: 40 },
  { sku: "LTN-150", name: "150-lumen lantern", qty: -12, cost: 9 }
];
