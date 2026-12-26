/* The sums behind the chart's indicators (capital.html). Prices in, one number per candle out; NaN where there are too few candles.
   SuperTrend and the plain averages are worked out the same way as in the desk's strategies, so the lines match what an algo sees. */
window.DeskInd = (() => {
  "use strict";
  const nans = (n) => new Array(n).fill(NaN);
  function sma(v, len) {
    const out = nans(v.length); let s = 0;
    for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= len) s -= v[i - len]; if (i >= len - 1) out[i] = s / len; }
    return out;
  }
  // An average that starts as the plain average of the first `len` numbers, then moves `a` of the way to each new one
  function smooth(v, len, a) {
    const out = nans(v.length); let i = v.findIndex((x) => !isNaN(x)); if (i < 0 || v.length - i < len) return out;
    let prev = 0; for (let j = i; j < i + len; j++) prev += v[j] / len;
    out[i += len - 1] = prev;
    for (i++; i < v.length; i++) out[i] = prev = a * v[i] + (1 - a) * prev;
    return out;
  }
  const ema = (v, len) => smooth(v, len, 2 / (len + 1)), wilder = (v, len) => smooth(v, len, 1 / len);
  function bollinger(c, len = 20, k = 2) {
    const mid = sma(c, len), up = nans(c.length), lo = nans(c.length);
    for (let i = len - 1; i < c.length; i++) { let s = 0; for (let j = i - len + 1; j <= i; j++) s += (c[j] - mid[i]) ** 2; const d = k * Math.sqrt(s / len); up[i] = mid[i] + d; lo[i] = mid[i] - d; }
    return { mid, up, lo };
  }
  function supertrend(h, l, c, len = 10, mult = 3) { // up: the line under a rising price; dn: the line over a falling one
    const n = c.length, atr = wilder(h.map((x, i) => (i ? Math.max(x - l[i], Math.abs(x - c[i - 1]), Math.abs(l[i] - c[i - 1])) : x - l[i])), len);
    const up = nans(n), dn = nans(n); let u = NaN, d = NaN, t = 1;
    for (let i = 0; i < n; i++) {
      if (isNaN(atr[i])) continue;
      const mid = (h[i] + l[i]) / 2, bu = mid - mult * atr[i], bd = mid + mult * atr[i], pu = isNaN(u) ? bu : u, pd = isNaN(d) ? bd : d, pc = i ? c[i - 1] : c[i];
      u = pc > pu ? Math.max(bu, pu) : bu; d = pc < pd ? Math.min(bd, pd) : bd;
      t = t < 0 && c[i] > pd ? 1 : t > 0 && c[i] < pu ? -1 : t;
      if (t > 0) up[i] = u; else dn[i] = d;
    }
    return { up, dn };
  }
  function rsi(c, len = 14) {
    const step = (sign) => wilder(c.map((x, i) => (i ? Math.max(0, sign * (x - c[i - 1])) : NaN)), len), g = step(1), f = step(-1);
    return g.map((x, i) => (isNaN(x) ? NaN : x + f[i] === 0 ? 50 : (100 * x) / (x + f[i])));
  }
  function macd(c, fast = 12, slow = 26, sig = 9) {
    const a = ema(c, fast), b = ema(c, slow), line = a.map((x, i) => x - b[i]), signal = ema(line, sig);
    return { line, signal, hist: line.map((x, i) => x - signal[i]) };
  }
  return { sma, ema, bollinger, supertrend, rsi, macd };
})();
