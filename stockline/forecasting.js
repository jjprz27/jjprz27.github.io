// Forecast methods, error metrics, time-based backtests and a conservative selection rule.
//
// Plain statistics on monthly sales history. No machine learning, and nothing trains itself:
// a method only replaces the baseline when it beats it out of sample by a clear margin,
// and a person still decides whether to act on it. Pure functions, no browser needed.

// ---------- series ----------

export const addMonths = (month, n) => { const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)) - 1 + n; return `${y + Math.floor(m / 12)}-${String(((m % 12) + 12) % 12 + 1).padStart(2, "0")}`; };
const monthIndex = month => Number(month.slice(5, 7)) - 1;

// ---------- metrics ----------
// WAPE: total absolute error / total actual (robust to small months, unlike MAPE).
// MAE: average absolute error, in units. Bias: total (forecast - actual) / total actual;
// positive means over-forecasting. Pairs with a missing value are skipped, never guessed.
export function errorMetrics(pairs) {
  const valid = pairs.filter(p => Number.isFinite(p.actual) && Number.isFinite(p.forecast));
  const n = valid.length;
  if (!n) return { n: 0, wape: null, mae: null, bias: null };
  const totalActual = valid.reduce((s, p) => s + p.actual, 0);
  const absError = valid.reduce((s, p) => s + Math.abs(p.forecast - p.actual), 0);
  const error = valid.reduce((s, p) => s + (p.forecast - p.actual), 0);
  return { n, mae: absError / n, wape: totalActual > 0 ? absError / totalActual : null, bias: totalActual > 0 ? error / totalActual : null };
}

// ---------- methods ----------
// Each method takes the history up to the forecast origin (nothing after it) and returns
// forecasts for the next `horizon` months, or null when it doesn't have enough history.

const known = history => history.filter(h => Number.isFinite(h.value));
const lastYear = (history, month) => history.find(h => h.month === addMonths(month, -12))?.value;

// Seasonal multipliers (Jan..Dec, average 1) from the history alone.
function seasonalIndex(history) {
  const sums = Array(12).fill(0), counts = Array(12).fill(0);
  for (const h of known(history)) { sums[monthIndex(h.month)] += h.value; counts[monthIndex(h.month)]++; }
  const means = sums.map((s, i) => counts[i] ? s / counts[i] : null);
  const present = means.filter(v => v !== null);
  const avg = present.reduce((a, b) => a + b, 0) / (present.length || 1);
  return means.map(v => v === null || !avg ? 1 : v / avg);
}

// The total of the last n calendar months (after skipping the latest `skip`), or null if any is
// missing, so a gap can't stretch "the last 12 months" over 14.
const sumLast = (history, n, skip = 0) => { const end = history.length - skip; if (end < n) return null; const slice = history.slice(end - n, end); return slice.every(h => Number.isFinite(h.value)) ? slice.reduce((s, h) => s + h.value, 0) : null; };

export const METHODS = {
  // Average month x seasonal multiplier
  // x today's pace (last 12 months against the average 12). Kept as the baseline and fallback.
  seasonalPace: {
    label: "Seasonal pattern x recent pace (baseline)", minHistory: 12,
    forecast(history, horizon) {
      const k = known(history);
      if (k.length < 12) return null;
      const index = seasonalIndex(history);
      const avgMonth = k.reduce((s, h) => s + h.value, 0) / k.length;
      const last12 = sumLast(history, 12);
      const pace = last12 !== null && avgMonth ? last12 / (avgMonth * 12) : 1; // No full last 12 months: no pace adjustment.
      const origin = history.at(-1).month;
      return Array.from({ length: horizon }, (_, i) => { const m = addMonths(origin, i + 1); return { month: m, forecast: avgMonth * pace * index[monthIndex(m)] }; });
    }
  },
  // Same month last year.
  seasonalNaive: {
    label: "Same month last year", minHistory: 12,
    forecast(history, horizon) {
      const origin = history.at(-1).month;
      const out = [];
      for (let i = 1; i <= horizon; i++) {
        const m = addMonths(origin, i);
        const base = i <= 12 ? lastYear(history, m) : out[i - 13]?.forecast;
        if (!Number.isFinite(base)) return null;
        out.push({ month: m, forecast: base });
      }
      return out;
    }
  },
  // Same month last year, grown by how the last 12 months compare with the 12 before.
  seasonalNaiveGrowth: {
    label: "Same month last year x yearly growth", minHistory: 24,
    forecast(history, horizon) {
      const last12 = sumLast(history, 12), prior12 = sumLast(history, 12, 12);
      if (last12 === null || !prior12) return null;
      const growth = last12 / prior12;
      const naive = METHODS.seasonalNaive.forecast(history, horizon);
      return naive && naive.map((p, i) => ({ month: p.month, forecast: p.forecast * growth ** (1 + Math.floor(i / 12)) }));
    }
  },
  // Regression on growth trend + calendar month (see trendRegressionFit). Each point carries an
  // ~80% range from the spread the fit leaves unexplained; it ignores uncertainty in the fitted
  // trend itself, so the real range widens further out.
  trendRegression: {
    label: "Regression: growth trend + month", minHistory: 24,
    forecast(history, horizon) {
      const fit = trendRegressionFit(history);
      if (!fit) return null;
      const origin = history.at(-1).month, z = 1.2816;
      return Array.from({ length: horizon }, (_, i) => {
        const month = addMonths(origin, i + 1), mu = regressionRow(history.length + i, month).reduce((s, x, j) => s + x * fit.coef[j], 0);
        return { month, forecast: Math.exp(mu + fit.sigma ** 2 / 2), low: Math.exp(mu - z * fit.sigma), high: Math.exp(mu + z * fit.sigma),
          params: { growthPerYear: Math.round(fit.growthPerYear * 1000) / 1000, sigma: Math.round(fit.sigma * 1000) / 1000 } };
      });
    }
  },
  // Holt-Winters exponential smoothing: level, trend and multiplicative seasonality, with the
  // smoothing weights chosen by a small grid search on the history only.
  holtWinters: {
    label: "Exponential smoothing (Holt-Winters)", minHistory: 24,
    forecast(history, horizon) {
      const y = history.map(h => h.value);
      if (y.length < 24 || y.some(v => !Number.isFinite(v) || v <= 0)) return null;
      let best = null;
      for (const a of [0.1, 0.2, 0.3, 0.5]) for (const b of [0, 0.05, 0.1, 0.2]) for (const g of [0.1, 0.2, 0.3, 0.5]) {
        const fit = holtWintersFit(y, a, b, g);
        if (fit && (!best || fit.sse < best.sse)) best = { ...fit, params: { alpha: a, beta: b, gamma: g } };
      }
      if (!best) return null;
      const origin = history.at(-1).month;
      return Array.from({ length: horizon }, (_, i) => ({ month: addMonths(origin, i + 1),
        forecast: Math.max(0, (best.level + (i + 1) * best.trend) * best.season[(y.length + i) % 12]), params: best.params }));
    }
  }
};

// ---------- regression: growth trend + calendar month ----------
// Least squares on log(value) = a + b * month number + a factor for each calendar month (January is
// the reference). On the log scale the trend is a steady growth rate and the month factors are
// multipliers, which matches a business that grows while keeping the same seasonal shape.
// Returns null without 24 positive months covering all 12 calendar months.
function solve(A, b) {
  const k = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((row, i) => row[k] / row[i]);
}
const regressionRow = (t, month) => [1, t, ...Array.from({ length: 11 }, (_, j) => monthIndex(month) === j + 1 ? 1 : 0)];
export function trendRegressionFit(history) {
  const points = history.map((h, t) => ({ t, month: h.month, value: h.value })).filter(p => Number.isFinite(p.value) && p.value > 0);
  if (points.length < 24 || new Set(points.map(p => monthIndex(p.month))).size < 12) return null;
  const X = points.map(p => regressionRow(p.t, p.month)), y = points.map(p => Math.log(p.value)), k = X[0].length;
  const XtX = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, row) => s + row[i] * row[j], 0)));
  const coef = solve(XtX, Array.from({ length: k }, (_, i) => X.reduce((s, row, r) => s + row[i] * y[r], 0)));
  if (!coef) return null;
  const fitted = X.map(row => row.reduce((s, x, i) => s + x * coef[i], 0)), residuals = y.map((v, i) => v - fitted[i]);
  const sse = residuals.reduce((s, r) => s + r * r, 0), mean = y.reduce((a, b) => a + b, 0) / y.length, sst = y.reduce((s, v) => s + (v - mean) ** 2, 0);
  // Trend alone, for comparison: how much of the variation the months explain on top of growth.
  const n = y.length, tMean = points.reduce((s, p) => s + p.t, 0) / n;
  const slope = points.reduce((s, p, i) => s + (p.t - tMean) * (y[i] - mean), 0) / points.reduce((s, p) => s + (p.t - tMean) ** 2, 0);
  const sseTrend = points.reduce((s, p, i) => s + (y[i] - mean - slope * (p.t - tMean)) ** 2, 0);
  const factors = [0, ...coef.slice(2)].map(Math.exp), avg = factors.reduce((a, b) => a + b, 0) / 12;
  return { coef, n, sigma: Math.sqrt(sse / (n - k)), r2: sst ? 1 - sse / sst : null, r2Trend: sst ? 1 - sseTrend / sst : null,
    growthPerYear: Math.exp(coef[1] * 12) - 1, seasonal: factors.map(f => f / avg),
    residualAutocorr: sse ? residuals.slice(1).reduce((s, r, i) => s + r * residuals[i], 0) / sse : null };
}

function holtWintersFit(y, alpha, beta, gamma) {
  const L = 12;
  const mean1 = y.slice(0, L).reduce((s, v) => s + v, 0) / L, mean2 = y.slice(L, 2 * L).reduce((s, v) => s + v, 0) / L;
  let level = mean1, trend = (mean2 - mean1) / L;
  const season = y.slice(0, L).map((v, i) => (v / mean1 + y[i + L] / mean2) / 2);
  let sse = 0;
  for (let t = L; t < y.length; t++) {
    const s = season[t % L];
    const predicted = (level + trend) * s;
    sse += (y[t] - predicted) ** 2;
    const prevLevel = level;
    level = alpha * (y[t] / s) + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    season[t % L] = gamma * (y[t] / level) + (1 - gamma) * s;
    if (!Number.isFinite(level) || level <= 0) return null;
  }
  return { level, trend, season, sse };
}

// ---------- backtesting ----------
// Rolling origin: for each month from `minTrain` on, forecast the next 1..maxHorizon months
// using only the months before it, then compare with what actually happened.
export function backtest(series, { methods = Object.keys(METHODS), minTrain = 24, maxHorizon = 3 } = {}) {
  const results = {};
  for (const name of methods) {
    const method = METHODS[name];
    const points = [];
    for (let o = Math.max(minTrain, method.minHistory); o < series.length; o++) {
      const history = series.slice(0, o);
      const forecast = method.forecast(history, maxHorizon);
      if (!forecast) continue;
      forecast.forEach((p, i) => {
        const actual = series[o + i]?.value;
        if (series[o + i] && Number.isFinite(actual)) points.push({ origin: history.at(-1).month, month: p.month, horizon: i + 1, forecast: p.forecast, actual });
      });
    }
    const byHorizon = Object.fromEntries(Array.from({ length: maxHorizon }, (_, i) => [i + 1, errorMetrics(points.filter(p => p.horizon === i + 1))]));
    results[name] = { label: method.label, points, overall: errorMetrics(points), byHorizon };
  }
  return results;
}

// ---------- selection ----------
// A challenger replaces the baseline only with enough out-of-sample evidence AND a clear
// improvement: WAPE at least `minImprovement` lower (relative), bias no worse than the
// baseline's by more than `biasTolerance`. Otherwise the baseline stays, with the reason.
export function selectMethod(results, { baseline = "seasonalPace", minPoints = 6, minImprovement = 0.1, biasTolerance = 0.05 } = {}) {
  const base = results[baseline]?.overall;
  if (!base || base.n < minPoints || base.wape === null) {
    return { selected: baseline, changed: false, sufficient: false, reason: `Not enough history to test methods yet (${base?.n || 0} out-of-sample checks; ${minPoints} needed). Keeping the baseline.` };
  }
  const contenders = Object.entries(results).filter(([name, r]) => name !== baseline && r.overall.n >= minPoints && r.overall.wape !== null)
    .map(([name, r]) => ({ name, ...r.overall, gain: 1 - r.overall.wape / base.wape }))
    .sort((a, b) => a.wape - b.wape);
  const winner = contenders.find(c => c.gain >= minImprovement && Math.abs(c.bias) <= Math.abs(base.bias) + biasTolerance);
  const pct = v => `${(v * 100).toFixed(1)}%`;
  if (!winner) {
    const nearest = contenders[0];
    return { selected: baseline, changed: false, sufficient: true,
      reason: nearest ? `No method beat the baseline by ${pct(minImprovement)} or more out of sample (best: ${results[nearest.name].label}, WAPE ${pct(nearest.wape)} vs ${pct(base.wape)}). Keeping the baseline.` : "No other method had enough history to compare. Keeping the baseline." };
  }
  return { selected: winner.name, changed: true, sufficient: true,
    reason: `${results[winner.name].label} had WAPE ${pct(winner.wape)} vs ${pct(base.wape)} for the baseline (${pct(winner.gain)} better) over ${winner.n} overlapping checks on past months, with bias ${pct(winner.bias)} vs ${pct(base.bias)}.` };
}

// ---------- forecasting ahead ----------
// Next `months` months from the selected method, falling back to the baseline if it can't run.
export function forecastAhead(series, method, months = 12, baseline = "seasonalPace") {
  const history = series.filter((h, i) => i < series.length);
  const run = name => METHODS[name]?.forecast(history, months);
  const primary = run(method);
  return primary ? { method, points: primary } : { method: baseline, points: run(baseline) || [], fellBack: method !== baseline };
}
