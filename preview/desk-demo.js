/* Sample data for the desk design previews. It stands in for the server, keeps everything in memory,
   and never touches the live desk. Every price, trade and person here is made up. */
(() => {
  "use strict";
  const Real = Date;
  // The market is always open here: the clock is moved to 11:40 on the latest weekday
  const ist = new Real(Real.now() + 198e5), back = ist.getUTCDay() === 0 ? 2 : ist.getUTCDay() === 6 ? 1 : 0;
  const SHIFT = Real.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - back, 11, 40) - 198e5 - Real.now();
  class D extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + SHIFT); } static now() { return Real.now() + SHIFT; } }
  const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

  let seed = 20261225; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), gauss = () => rnd() + rnd() + rnd() - 1.5;
  const r2 = (n) => Math.round(n * 100) / 100, r5 = (n) => Math.round(n * 20) / 20;
  // symbol, name, last close, today's move in %, lot size of its future
  const NSE = `RELIANCE|Reliance Industries|1412|1.18|500
HDFCBANK|HDFC Bank|986|0.64|550
ICICIBANK|ICICI Bank|1374|-0.42|700
INFY|Infosys|1628|2.31|400
TCS|Tata Consultancy Services|3104|1.72|175
SBIN|State Bank of India|972|-0.88|750
BHARTIARTL|Bharti Airtel|2086|0.37|475
ITC|ITC|402|-0.21|1600
LT|Larsen & Toubro|4032|1.05|175
AXISBANK|Axis Bank|1238|-1.36|625
KOTAKBANK|Kotak Mahindra Bank|2148|0.52|400
MARUTI|Maruti Suzuki|16240|-0.67|50
TATASTEEL|Tata Steel|172|2.94|5500
JSWSTEEL|JSW Steel|1168|2.12|675
HINDALCO|Hindalco Industries|842|3.46|700
SUNPHARMA|Sun Pharma|1784|-1.94|350
CIPLA|Cipla|1512|-1.12|375
DRREDDY|Dr Reddy's Laboratories|1264|-2.38|625
WIPRO|Wipro|262|1.47|3000
HCLTECH|HCL Technologies|1652|1.93|350
TECHM|Tech Mahindra|1566|2.66|600
BAJFINANCE|Bajaj Finance|1012|-1.71|750
TITAN|Titan Company|3892|0.83|175
ASIANPAINT|Asian Paints|2814|-2.05|250
ULTRACEMCO|UltraTech Cement|11780|-0.95|50
NTPC|NTPC|326|0.71|1500
POWERGRID|Power Grid|268|-0.58|1900
ONGC|ONGC|241|1.29|2250
COALINDIA|Coal India|388|-1.48|1350
ADANIPORTS|Adani Ports|1506|2.03|475
DLF|DLF|704|-2.77|825
TRENT|Trent|4186|-3.18|100
BEL|Bharat Electronics|402|3.05|1425
HAL|Hindustan Aeronautics|4488|2.48|150
VEDL|Vedanta|522|3.82|1150
INDIGO|InterGlobe Aviation|5742|-2.22|150`.split("\n").map((l) => l.split("|"));
  const P = {}, C = {}, V = {}, TOK = {}, INST = {}; let tok = 1000;
  const add = (sym, close, pct, vol = 1) => { C[sym] = close; P[sym] = r5(close * (1 + pct / 100)); V[sym] = vol; TOK[sym] = String(++tok); return TOK[sym]; };
  const now = new D(), day = (d) => new Real(d.getTime() + 198e5).toISOString().slice(0, 10);
  const lastTue = (m) => { const d = new Real(Real.UTC(now.getUTCFullYear(), now.getUTCMonth() + m + 1, 0)); while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() - 1); return d; };
  const EXP = [0, 1, 2].map(lastTue).filter((d) => d > now).slice(0, 2), MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" "), code = (d) => String(d.getUTCFullYear()).slice(2) + MON[d.getUTCMonth()] + "FUT";
  const HEAD = "instrument_token,tradingsymbol,name,expiry,lot_size,instrument_type,segment", push = (ex, ...c) => (INST[ex] = INST[ex] || [HEAD]).push(c.join(","));
  const IDX = [["NSE", "NIFTY 50", "NIFTY 50", 26140, 0.74, "NIFTY", 65, "NFO"], ["NSE", "NIFTY BANK", "NIFTY BANK", 59320, -0.28, "BANKNIFTY", 30, "NFO"], ["BSE", "SENSEX", "SENSEX", 85460, 0.69, "SENSEX", 20, "BFO"]];
  IDX.forEach(([ex, s, n, c, p, u, lot, fo]) => { push(ex, add(`${ex}:${s}`, c, p, 0.4), s, n, "", 1, "EQ", "INDICES"); EXP.forEach((e, i) => push(fo, add(`${fo}:${u}${code(e)}`, c * (1.003 + i * 0.004), p, 0.4), u + code(e), u, day(e), lot, "FUT", fo + "-FUT")); });
  NSE.forEach(([s, n, c, p, lot]) => { push("NSE", add("NSE:" + s, +c, +p), s, n, "", 1, "EQ", "NSE"); push("NFO", add(`NFO:${s}${code(EXP[0])}`, c * 1.004, +p), s + code(EXP[0]), s, day(EXP[0]), lot, "FUT", "NFO-FUT"); });
  [["GOLDM", 136200, 0.46], ["SILVERM", 204600, 1.22], ["CRUDEOIL", 5290, -1.06]].forEach(([s, c, p]) => push("MCX", add(`MCX:${s}${code(EXP[0])}`, c, p), s + code(EXP[0]), s, day(EXP[0]), 1, "FUT", "MCX-FUT"));
  push("CDS", add("CDS:USDINR" + code(EXP[0]), 89.8, 0.08, 0.2), "USDINR" + code(EXP[0]), "USDINR", day(EXP[0]), 1, "FUT", "CDS-FUT");
  INST.DELTA = [HEAD + ",mult,contract,unit"];
  [["BTCUSD", "Bitcoin", 88240, 1.92, 0.001, "BTC"], ["ETHUSD", "Ethereum", 2974, -1.31, 0.01, "ETH"], ["SOLUSD", "Solana", 123.4, 2.6, 1, "SOL"]].forEach(([s, n, c, p, k, u]) => INST.DELTA.push([add("DELTA:" + s, c, p, 2), s, n, "", 1, "PERP", "PERP", k * 85, k, u].join(",")));
  const bySym = Object.fromEntries(Object.entries(TOK).map(([s, t]) => [t, s]));

  // Prices take one small step each time the desk asks for them
  function step() { for (const s in P) if (rnd() < 0.62) { const pull = (C[s] * 0.0002) * gauss() * V[s]; P[s] = s.startsWith("DELTA") ? r2(P[s] + pull * 1.5) : r5(P[s] + pull); } }

  // Candles that end at the current price, only at times when that market is open
  function candles(sym, iv) {
    const ex = sym.split(":")[0], min = { minute: 1, "5minute": 5, "15minute": 15, "30minute": 30, "60minute": 60, "4hour": 240, "6hour": 360 }[iv], N = 260, t = [];
    if (!min) { const d = new Real(D.now() + 198e5), at = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()], mon = (d.getUTCDay() + 6) % 7;
      for (let i = 0; t.length < N && i < 900; i++) { const x = iv === "month" ? Real.UTC(at[0], at[1] - i, 1) : iv === "week" ? Real.UTC(at[0], at[1], at[2] - mon - 7 * i) : Real.UTC(at[0], at[1], at[2] - i); if (iv === "day" && ex !== "DELTA" && new Real(x).getUTCDay() % 6 === 0) continue; if (iv === "month" && i > 90) break; t.push(x - 198e5); } }
    else { const all = ex === "DELTA", a = all ? 0 : ex === "MCX" || ex === "CDS" ? 540 : 555, z = all ? 1440 : ex === "MCX" ? 1410 : ex === "CDS" ? 1020 : 930, off = all ? 0 : 198e5, n = D.now() + off, d0 = Math.floor(n / 864e5);
      for (let d = d0; t.length < N; d--) { if (!all && new Real(d * 864e5).getUTCDay() % 6 === 0) continue; for (let m = a + Math.floor((z - a - 1) / min) * min; m >= a && t.length < N; m -= min) { const x = d * 864e5 + m * 6e4; if (x <= n) t.push(x - off); } } }
    t.reverse(); const p = P[sym], today = day(new D()), cut = min ? t.findIndex((x) => day(new Real(x)) === today) : -1, vol = (min ? 0.00055 * Math.sqrt(min) : { day: 0.011, week: 0.022, month: 0.045 }[iv]) * Math.sqrt(V[sym]);
    // walk backwards from the price now; yesterday's last candle ends at yesterday's close
    const c = Array(t.length); let v = p, dir = 0;
    for (let i = t.length - 1; i >= 0; i--) { if (i === cut - 1) v = C[sym]; else if (cut >= 0 && i >= cut) v += (C[sym] * (1 + (p / C[sym] - 1) * 0.35) - v) * (1 / (i - cut + 4)); c[i] = v; dir = dir * 0.86 + gauss() * 0.7; v = v * (1 - (gauss() * vol + dir * vol * 0.5)); }
    c[c.length - 1] = p;
    return t.map((x, i) => { const o = i && i !== cut ? c[i - 1] : c[i] * (1 + gauss() * vol), h = Math.max(o, c[i]) * (1 + rnd() * vol * 0.8), l = Math.min(o, c[i]) * (1 - rnd() * vol * 0.8); return [new Real(x).toISOString(), r2(o), r2(h), r2(l), r2(c[i])]; });
  }

  // Strategies, algos and trades
  const RULES = {
    supertrend: ["SuperTrend", "SuperTrend (10, 3). Buys when it turns up, sells when it turns down. The SuperTrend line is the trailing stop."],
    redbar: ["Red Bar", "Marks the first strong red candle of the day. Sells below its low, with the stop loss above its high."],
    callput: ["Call-Put", "Buys a call when the index breaks up and a put when it breaks down. Closes before the end of the day."],
    ema: ["EMA crossover", "Buys when the 9 EMA crosses above the 21 EMA. Sells when it crosses below."],
  };
  const catalog = Object.entries(RULES).map(([id, [name, rules]]) => ({ id, name, rules, intervals: id === "redbar" ? ["std", "5m", "15m", "30m", "60m"] : ["5m", "15m", "30m", "60m"], entry: id === "redbar" ? "1m" : undefined, options: id === "callput" }));
  let id = 100; const iso = (minsAgo) => new Real(D.now() - minsAgo * 6e4).toISOString();
  const mk = (o) => ({ id: ++id, qty: 1, closed_qty: 0, partial_pnl: 0, product: "MIS", otype: "MARKET", mult: 1, user_name: "Demo", created_at: o.entry_at, sl: null, target: null, ...o });
  const open = (symbol, side, qty, off, ago, x = {}) => { const e = r5(P[symbol] * (1 + off / 100)); return mk({ symbol, side, qty, status: "OPEN", entry_price: e, entry_at: iso(ago), strategy: "manual", ...x }); };
  const BTC = { mult: 0.085 }, algo = (strategy, bot_id, tf, x) => ({ strategy, bot_id, tf, ...x });
  let orders = [
    open("NSE:RELIANCE", "BUY", 60, -0.62, 74, { sl: r5(P["NSE:RELIANCE"] * 0.988), target: r5(P["NSE:RELIANCE"] * 1.014) }),
    open("NSE:INFY", "BUY", 40, -0.94, 96, algo("supertrend", 1, "15m", { sl: r5(P["NSE:INFY"] * 0.985) })),
    open("NSE:AXISBANK", "SELL", 50, 0.41, 51, algo("ema", 2, "15m/5m", { sl: r5(P["NSE:AXISBANK"] * 1.011) })),
    open("DELTA:BTCUSD", "BUY", 6, -0.55, 310, algo("supertrend", 3, "60m", { sl: r2(P["DELTA:BTCUSD"] * 0.978), ...BTC })),
    mk({ symbol: "NSE:SBIN", side: "BUY", qty: 100, status: "PENDING", otype: "LIMIT", limit_price: r5(P["NSE:SBIN"] * 0.99), strategy: "manual", entry_at: null, created_at: iso(33) }),
  ];
  const PAIRS = [["NSE:RELIANCE", "manual", null, null, 60], ["NSE:INFY", "supertrend", 1, "15m", 40], ["NSE:AXISBANK", "ema", 2, "15m/5m", 50], ["DELTA:BTCUSD", "supertrend", 3, "60m", 6], ["NSE:NIFTY 50", "redbar", 4, "std", 10], ["NSE:TATASTEEL", "ema", 2, "5m", 300]];
  for (let i = 0; i < 46; i++) {
    const [symbol, strategy, bot_id, tf, qty] = PAIRS[Math.floor(rnd() * PAIRS.length)], ago = 40 + Math.round((46 - i) * 205 * (0.92 + rnd() * 0.16)), won = rnd() < 0.61, side = rnd() < 0.62 ? "BUY" : "SELL", mult = symbol.startsWith("DELTA") ? 0.085 : 1;
    let at = new Real(D.now() - ago * 6e4), l = new Real(at.getTime() + 198e5); while (l.getUTCDay() % 6 === 0) l = new Real(l.getTime() - 864e5);
    const m = l.getUTCHours() * 60 + l.getUTCMinutes(); if (m < 585 || m > 925) l.setUTCHours(10 + Math.floor(rnd() * 5), Math.floor(rnd() * 60)); at = new Real(l.getTime() - 198e5); if (at.getTime() > D.now() - 9e5) at = new Real(D.now() - 9e5 - rnd() * 3e6);
    const e = r5(P[symbol] * (1 + gauss() * 0.02)), move = (won ? 0.3 + rnd() * 0.9 : -(0.2 + rnd() * 0.55)) / 100, x = r5(e * (1 + move * (side === "BUY" ? 1 : -1)));
    orders.push(mk({ symbol, side, qty, strategy, bot_id, tf, mult, status: "CLOSED", entry_price: e, entry_at: new Real(at.getTime() - 45 * 6e4).toISOString(), exit_price: x, exit_at: at.toISOString(), exit_reason: won ? (rnd() < 0.5 ? "Target hit" : "Trailing stop") : "Stop loss hit", pnl: r2((side === "BUY" ? x - e : e - x) * qty * mult) }));
  }
  const bot = (id, strategy, symbol, interval, lots, side) => { const o = orders.find((x) => x.bot_id === id && x.status === "OPEN"); return { id, strategy, name: RULES[strategy][0], symbol, trading: symbol, interval, enabled: 1, following: true, followers: 1, lots, side, entry: o && o.entry_price, stop: o && o.sl, last: iso(2), my_pnl: 0 }; };
  let bots = [bot(1, "supertrend", "NSE:INFY", "15m", 40, "LONG"), bot(2, "ema", "NSE:AXISBANK", "15m/5m", 50, "SHORT"), bot(3, "supertrend", "DELTA:BTCUSD", "60m", 6, "LONG"), bot(4, "redbar", "NSE:NIFTY 50", "std", 10, "FLAT")];
  let lists = [{ name: "My stocks", symbols: ["NSE:NIFTY 50", "NSE:RELIANCE", "NSE:INFY", "NSE:HDFCBANK", "NSE:TATASTEEL", "NSE:AXISBANK", "DELTA:BTCUSD", "NSE:SBIN"] }, { name: "Futures", symbols: ["NFO:NIFTY" + code(EXP[0]), "MCX:GOLDM" + code(EXP[0]), "MCX:CRUDEOIL" + code(EXP[0])] }];
  let users = [{ id: 1, name: "Demo", email: "demo@example.com", role: "admin", active: 1, capital: 1000000, created_at: iso(9000) }, { id: 2, name: "Sample user", email: "sample@example.com", role: "trader", active: 1, capital: 500000, loss_limit: 5000, created_at: iso(5000) }, { id: 3, name: "New request", email: "new@example.com", role: "trader", pending: 1, active: 0, capital: 1000000, created_at: iso(48) }];
  const events = []; const say = (text, at) => events.unshift({ at: at || new D().toISOString(), text });
  const num = (v) => Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), nm = (s) => (s === "manual" ? "" : RULES[s][0] + ": ");
  orders.filter((o) => o.status !== "PENDING").flatMap((o) => [[o.entry_at, `${nm(o.strategy)}${o.side} ${o.symbol} at ${num(o.entry_price)}`], ...(o.exit_at ? [[o.exit_at, `${nm(o.strategy)}${o.exit_reason}, ${o.symbol} closed at ${num(o.exit_price)}, P&L ${o.pnl < 0 ? "-" : "+"}${num(Math.abs(o.pnl))}`]] : [])]).sort((a, b) => a[0].localeCompare(b[0])).slice(-40).forEach(([at, t]) => say(t, at));

  const closed = () => orders.filter((o) => o.status === "CLOSED"), pnlOf = (o, p) => r2((o.side === "BUY" ? p - o.entry_price : o.entry_price - p) * o.qty * o.mult);
  const close = (o, why) => { o.status = "CLOSED"; o.exit_price = P[o.symbol]; o.exit_at = new D().toISOString(); o.exit_reason = why; o.pnl = pnlOf(o, o.exit_price); say(`${why}: ${o.symbol} closed at ${num(o.exit_price)}, P&L ${o.pnl < 0 ? "-" : "+"}${num(Math.abs(o.pnl))}`); };
  function engine() { orders.forEach((o) => { const p = P[o.symbol], up = o.side === "BUY";
    if (o.status === "PENDING" && (up ? p <= o.limit_price : p >= o.limit_price)) { o.status = "OPEN"; o.entry_price = p; o.entry_at = new D().toISOString(); say(`Limit ${o.qty} ${o.symbol} filled at ${num(p)}`); }
    else if (o.status === "OPEN" && o.sl && (up ? p <= o.sl : p >= o.sl)) close(o, "Stop loss hit"); else if (o.status === "OPEN" && o.target && (up ? p >= o.target : p <= o.target)) close(o, "Target hit"); }); }
  const summary = () => { const c = closed(), s = (l) => r2(l.reduce((a, o) => a + o.pnl, 0)), wins = c.filter((o) => o.pnl > 0).length, t = day(new D()); return { booked: s(c), bookedToday: s(c.filter((o) => day(new Real(o.exit_at)) === t)), closed: c.length, wins, winRate: c.length ? Math.round((wins / c.length) * 1000) / 10 : null, capital: 1000000 }; };
  function strategies(from) {
    const m = {}; orders.forEach((o) => { if (o.status === "PENDING" || (o.exit_at && from && day(new Real(o.exit_at)) < from)) return; const k = [o.strategy, o.symbol, o.tf].join("|"), d = (m[k] = m[k] || { strategy: o.strategy, symbol: o.symbol, tf: o.tf, trades: 0, wins: 0, pnl: 0, open: 0 }); if (o.status === "OPEN") d.open++; else { d.trades++; d.wins += o.pnl > 0; d.pnl = r2(d.pnl + o.pnl); } });
    return { strategies: [{ id: "manual", name: "Manual", rules: "Trades you place yourself.", status: "active" }, ...catalog.map((c) => ({ id: c.id, name: c.name, rules: c.rules, status: "active", auto: true }))].map((s) => Object.values(m).filter((d) => d.strategy === s.id).reduce((a, d) => ({ ...a, trades: a.trades + d.trades, wins: a.wins + d.wins, pnl: r2(a.pnl + d.pnl), open: a.open + d.open }), { ...s, trades: 0, wins: 0, pnl: 0, open: 0 })), detail: Object.values(m) };
  }
  const no = (t) => { throw new Error(t); }, NO = "This is a design preview, so that part is switched off here.";
  function answer(path, q, method, b) {
    const o = b && b.id && orders.find((x) => x.id === b.id);
    switch (path) {
      case "/auth/state": return { needsSetup: false, signup: true };
      case "/auth/login": return { token: "demo" };
      case "/auth/signup": case "/auth/admin-reset": case "/me/password": case "/kite/start": case "/admin/telegram/test": return no(NO);
      case "/me": return { user: users[0], waiting: users.filter((u) => u.pending).length };
      case "/status": return { connected: true, delta: true };
      case "/watchlists": if (b) lists = b.lists; return { lists };
      case "/ltp": { step(); engine(); const prices = {}, closes = {}; q.get("symbols").split(",").forEach((s) => { if (P[s] != null) { prices[s] = P[s]; closes[s] = C[s]; } }); return { prices, closes, stale: false }; }
      case "/instruments": return (INST[q.get("exchange")] || [HEAD]).join("\n");
      case "/candles": return { interval: q.get("interval"), candles: candles(bySym[q.get("token")], q.get("interval")) };
      case "/summary": return summary();
      case "/activity": return { events: events.slice(0, 60) };
      case "/strategies": return strategies(q.get("from"));
      case "/bots": bots.forEach((x) => (x.last = iso(1), x.my_pnl = r2(orders.filter((t) => t.bot_id === x.id && t.symbol === x.symbol).reduce((a, t) => a + (t.status === "OPEN" ? pnlOf(t, P[t.symbol]) : day(new Real(t.exit_at)) === day(new D()) ? t.pnl : 0), 0)))); return { canStart: true, twoFrames: true, telegram: true, catalog, bots };
      case "/bots/start": bots.push({ ...bot(++id, b.strategy, b.symbol, b.entry && b.entry !== b.interval ? b.interval + "/" + b.entry : b.interval, b.lots, "FLAT") }); return { ok: true };
      case "/bots/follow": { const x = bots.find((t) => t.id === b.id); if (b.on) x.lots = b.lots; else bots = bots.filter((t) => t !== x); return { ok: true }; }
      case "/orders": {
        if (!b) return { orders: q.get("status") === "closed" ? closed().filter((x) => (!q.get("strategy") || x.strategy === q.get("strategy")) && (!q.get("from") || day(new Real(x.exit_at)) >= q.get("from"))) : orders.filter((x) => x.status !== "CLOSED" || day(new Real(x.exit_at)) === day(new D())) };
        const lim = b.otype === "LIMIT", at = new D().toISOString(), n = mk({ symbol: b.symbol, side: b.side, qty: b.qty, otype: b.otype, product: b.product, strategy: b.strategy, sl: +b.sl || null, target: +b.target || null, limit_price: +b.limit || null, mult: b.symbol.startsWith("DELTA") ? 85 * { BTC: 0.001, ETH: 0.01, SOL: 1 }[b.symbol.slice(6, 9)] : 1, status: lim ? "PENDING" : "OPEN", entry_price: lim ? null : P[b.symbol], entry_at: lim ? null : at, created_at: at });
        orders.unshift(n); say(lim ? `${b.side} ${b.qty} ${b.symbol} limit ${num(b.limit)} placed` : `${b.side} ${b.qty} ${b.symbol} filled at ${num(n.entry_price)}`); return { order: n };
      }
      case "/orders/modify": o.sl = +b.sl || null; o.target = +b.target || null; return { order: o };
      case "/orders/exit": close(o, "Manual exit"); return { order: o };
      case "/orders/cancel": orders = orders.filter((x) => x !== o); say(`Cancelled ${o.side} ${o.qty} ${o.symbol}`); return { ok: true };
      case "/my-strategies": return b ? no(NO) : { strategies: [], ai: true };
      case "/admin/users": return b ? no(NO) : { users, canDelete: true };
      case "/admin/users/update": Object.assign(users.find((u) => u.id === b.id), b, b.active ? { pending: 0 } : {}); return { ok: true };
      case "/admin/users/delete": users = users.filter((u) => u.id !== b.id); return { ok: true };
      default: return no(NO);
    }
  }
  window.DEMO = {
    Date: D, now: () => D.now(), local: store(), session: store(),
    fetch: async (url, opt = {}) => {
      const u = new URL(url, location.href); await new Promise((ok) => setTimeout(ok, u.pathname === "/candles" ? 120 : 30));
      try { const r = structuredCloneSafe(answer(u.pathname, u.searchParams, opt.method, opt.body ? JSON.parse(opt.body) : null)); return { ok: true, status: 200, text: async () => r, json: async () => r }; }
      catch (e) { return { ok: false, status: 400, json: async () => ({ error: e.message }) }; }
    },
  };
  const structuredCloneSafe = (r) => (typeof r === "string" ? r : JSON.parse(JSON.stringify(r)));

  document.addEventListener("DOMContentLoaded", () => {
    const look = document.documentElement.dataset.look, bar = document.createElement("div"); bar.className = "demo";
    bar.innerHTML = `<span>Preview<i class="w" style="font-style:normal"> of the new desk</i>, sample prices</span>` + ["a", "b", "c"].map((k) => `<a href="desk-${k}.html"${k === look ? ' class="on" aria-current="page"' : ""} aria-label="Option ${k.toUpperCase()}">${k.toUpperCase()}</a>`).join("") + `<a href="desk.html" style="padding:0 6px">All</a>`;
    document.body.prepend(bar);
    // The login is filled in, so one tap shows how the desk opens
    document.getElementById("lgEmail").value = "demo@example.com"; document.getElementById("lgPass").value = "preview only";
  });
})();
