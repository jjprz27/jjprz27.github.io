// Turns a forecast into dates: when each product runs low, when to start building it, and when
// to order the parts it shares with other products. Pure functions, no browser needed.
const DAY = 864e5;
export const toDate = iso => new Date(iso + "T00:00:00Z");
export const addDays = (iso, n) => new Date(toDate(iso).getTime() + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
const daysInMonth = month => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

// Units per day from today on, spreading each month's forecast evenly over its days.
export function dailyDemand(points, today, horizon, lift = 0) {
  const perDay = new Map(points.map(p => [p.month, p.forecast * (1 + lift) / daysInMonth(p.month)]));
  return Array.from({ length: horizon }, (_, d) => perDay.get(addDays(today, d).slice(0, 7)) ?? 0);
}

// First day the stock left no longer covers the next `buffer` days of demand (null: never).
export function lowDay(stock, demand, buffer) {
  const sum = [0]; for (const d of demand) sum.push(sum.at(-1) + d);
  for (let d = 0; d + buffer < demand.length; d++) {
    const need = sum[d + buffer] - sum[d];
    if (need > 0 && stock - sum[d] < need) return d;
  }
  return null;
}

export function status(day) {
  if (day === null) return "ok";
  return day < 0 ? "late" : day <= 7 ? "week" : day <= 30 ? "month" : "ok";
}

export function buildPlan({ products, components, forecasts, today, lift = 0, delay = 0, buffer = 21, cover = 60, horizon = 330 }) {
  const items = [], partDemand = new Map(components.map(c => [c.id, { demand: Array(horizon).fill(0), users: [] }]));
  const quantity = (demand, from) => demand.slice(from, from + cover).reduce((s, v) => s + v, 0);

  for (const p of products) {
    const demand = dailyDemand(forecasts[p.id], today, horizon, lift);
    const low = lowDay(p.stock, demand, buffer), lead = p.days + (p.type === "buy" ? delay : 0);
    const need = low ?? horizon;
    items.push({ id: p.id, name: p.name, kind: p.type, unit: "units", stock: p.stock, lead, low, act: low === null ? null : low - lead,
      qty: low === null ? 0 : Math.ceil(quantity(demand, need) / 10) * 10, cost: p.cost, parts: p.parts || null, demand });
    // Parts are used when units are built, which is `days` before they are needed on the shelf.
    if (p.parts) for (const [id, per] of Object.entries(p.parts)) {
      const part = partDemand.get(id);
      part.users.push(p.id);
      for (let d = need; d < horizon; d++) part.demand[Math.max(0, d - p.days)] += demand[d] * per;
    }
  }
  for (const c of components) {
    const { demand, users } = partDemand.get(c.id);
    const low = lowDay(c.stock, demand, buffer), lead = c.days + delay;
    items.push({ id: c.id, name: c.name, kind: "part", unit: c.unit, stock: c.stock, lead, low, act: low === null ? null : low - lead,
      qty: low === null ? 0 : Math.ceil(quantity(demand, low) / c.pack) * c.pack, cost: c.cost, users, demand });
  }
  return items.map(i => ({ ...i, status: status(i.act) })).sort((a, b) => (a.act ?? 1e9) - (b.act ?? 1e9));
}

// Flags stock records that can't be trusted, with the reason in plain words.
export function checkRecords(records) {
  return records.map(r => ({ ...r, value: r.qty * r.cost,
    issue: r.qty === 9999 ? "Placeholder quantity" : r.qty < 0 ? "Below zero" : !r.sku ? "No SKU" : "" }));
}
