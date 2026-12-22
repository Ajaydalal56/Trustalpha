// TrustAlpha Capital desk server – Cloudflare Worker (Phase 1: paper trading only)
//
// What it does
//   - User accounts and logins (BRD 4.1)
//   - Live Zerodha Kite prices, only for logged-in users (BRD 4.2)
//   - Watchlists, paper orders, SL/target exits and P&L, saved in a database (BRD 4.3 to 4.6)
//   - Strategy list with win ratio and P&L (BRD 4.7)
//   - An order engine that fills limit orders and fires SL/target exits even when
//     nobody has the desk open (runs every minute from a Cron Trigger, and on every price poll)
//
// PAPER ONLY. This file has no call that places, modifies or cancels a real order at Zerodha.
//
// Needs, in Cloudflare (Worker > Settings):
//   Secrets:   KITE_API_KEY, KITE_API_SECRET, SITE_PASSWORD (also used once, to create the first admin)
//   Bindings:  KV namespace, variable name KITE
//              D1 database,  variable name DB   (tables are created automatically)
//   Triggers:  Cron  "* * * * *"  (every minute)
// Kite developer console > Redirect URL:  https://<this worker>/kite/callback

const SITE = "https://trustalpha.in";
const DESK = `${SITE}/capital-app.html`;
const ALLOWED_ORIGINS = ["https://trustalpha.in", "https://www.trustalpha.in"];
const SESSION_HOURS = 12;
const DEFAULT_CAPITAL = 1000000; // ₹10 lakh paper capital per user (BRD A5)
const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "MCX", "CDS", "BCD", "NCO"];
const SYMBOL_RE = /^(NSE|BSE|NFO|BFO|MCX|CDS|BCD|NCO):[A-Z0-9&\-. ]{1,60}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
// [square-off hour, minute, market close hour, minute] in IST, per exchange
const SESSIONS = {
  NSE: [15, 20, 15, 30], BSE: [15, 20, 15, 30], NFO: [15, 20, 15, 30], BFO: [15, 20, 15, 30],
  CDS: [16, 45, 17, 0], BCD: [16, 45, 17, 0], MCX: [23, 25, 23, 30], NCO: [23, 25, 23, 30],
};
const IST = 5.5 * 3600_000;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get("Origin") || "";
    const allowed = env.EXTRA_ORIGIN ? [...ALLOWED_ORIGINS, env.EXTRA_ORIGIN] : ALLOWED_ORIGINS;
    const cors = {
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0],
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
    const back = (q) => Response.redirect(`${env.DESK_URL || DESK}?${q}`, 302);

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const path = url.pathname;
    const body = async () => (req.method === "GET" ? {} : await req.json().catch(() => ({})));

    try {
      const missing = ["KITE_API_KEY", "KITE_API_SECRET", "SITE_PASSWORD"].filter((k) => !env[k]);
      if (!env.KITE) missing.push("KV binding KITE");
      if (!env.DB) missing.push("D1 binding DB");
      if (missing.length) return json({ error: "Server setup missing: " + missing.join(", ") }, 500);
      await ensureSchema(env);

      // ---------- Zerodha redirect back (no site session header on this one) ----------
      if (path === "/kite/login") {
        const n = url.searchParams.get("n") || "";
        if (!/^[0-9a-f]{32}$/.test(n) || !(await env.KITE.get("nonce:" + n))) return back("kite=login");
        return Response.redirect(
          `https://kite.zerodha.com/connect/login?v=3&api_key=${encodeURIComponent(env.KITE_API_KEY)}&redirect_params=${encodeURIComponent("n=" + n)}`, 302);
      }
      if (path === "/kite/callback") {
        const n = url.searchParams.get("n") || "";
        const rt = url.searchParams.get("request_token");
        if (!/^[0-9a-f]{32}$/.test(n) || !(await env.KITE.get("nonce:" + n))) return back("kite=login");
        await env.KITE.delete("nonce:" + n);
        if (url.searchParams.get("status") !== "success" || !rt) return back("kite=error");
        const checksum = await sha256hex(env.KITE_API_KEY + rt + env.KITE_API_SECRET);
        const r = await fetch(`${kiteBase(env)}/session/token`, {
          method: "POST",
          headers: { "X-Kite-Version": "3", "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ api_key: env.KITE_API_KEY, request_token: rt, checksum }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.data || !d.data.access_token) return back("kite=error");
        await env.KITE.put("token", JSON.stringify({ access: d.data.access_token, user: d.data.user_id || "" }),
          { expirationTtl: secondsUntilNext6amIST() });
        return back("kite=ok");
      }

      // ---------- Accounts ----------
      if (path === "/auth/state") {
        const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
        return json({ needsSetup: !c || c.n === 0 });
      }
      if (path === "/auth/setup" && req.method === "POST") {
        const b = await body();
        const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
        if (c && c.n > 0) return json({ error: "Setup is already done. Please log in." }, 409);
        if (!(await safeEqual(String(b.setupKey || ""), env.SITE_PASSWORD))) return json({ error: "Wrong setup key" }, 401);
        const err = checkNewUser(b);
        if (err) return json({ error: err }, 400);
        const u = await createUser(env, b.name, b.email, b.password, "admin");
        return json({ token: await makeSession(env, u), user: publicUser(u) });
      }
      if (path === "/auth/login" && req.method === "POST") {
        const b = await body();
        const email = String(b.email || "").trim().toLowerCase();
        const u = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
        const ok = u ? await checkPassword(String(b.password || ""), u.salt, u.pass) : await checkPassword("x", "00", "00");
        if (!u || !ok) return json({ error: "Wrong email or password" }, 401);
        if (!u.active) return json({ error: "This account is turned off. Ask the admin." }, 403);
        return json({ token: await makeSession(env, u), user: publicUser(u) });
      }

      // Everything below needs a logged-in user
      const me = await currentUser(req, env);
      if (!me) return json({ error: "Please log in again", relogin: true }, 401);
      const isAdmin = me.role === "admin";
      const adminOnly = () => json({ error: "Only the admin can do this" }, 403);

      if (path === "/me") return json({ user: publicUser(me) });
      if (path === "/me/password" && req.method === "POST") {
        const b = await body();
        if (!(await checkPassword(String(b.old || ""), me.salt, me.pass))) return json({ error: "Current password is wrong" }, 400);
        if (String(b.password || "").length < 8) return json({ error: "New password needs 8 or more characters" }, 400);
        const { salt, hash } = await hashPassword(String(b.password));
        await env.DB.prepare("UPDATE users SET pass = ?, salt = ?, sess_ver = sess_ver + 1 WHERE id = ?").bind(hash, salt, me.id).run();
        const u = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(me.id).first();
        return json({ token: await makeSession(env, u) });
      }

      // ---------- Admin: users ----------
      if (path === "/admin/users" && req.method === "GET") {
        if (!isAdmin) return adminOnly();
        const { results } = await env.DB.prepare("SELECT * FROM users ORDER BY id").all();
        return json({ users: results.map(publicUser) });
      }
      if (path === "/admin/users" && req.method === "POST") {
        if (!isAdmin) return adminOnly();
        const b = await body();
        const err = checkNewUser(b);
        if (err) return json({ error: err }, 400);
        const role = b.role === "admin" ? "admin" : "trader";
        const exists = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(String(b.email).trim().toLowerCase()).first();
        if (exists) return json({ error: "A user with this email already exists" }, 409);
        const u = await createUser(env, b.name, b.email, b.password, role);
        return json({ user: publicUser(u) });
      }
      if (path === "/admin/users/update" && req.method === "POST") {
        if (!isAdmin) return adminOnly();
        const b = await body();
        const u = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(Number(b.id)).first();
        if (!u) return json({ error: "User not found" }, 404);
        if (u.id === me.id && (b.active === false || b.role === "trader")) return json({ error: "You can't turn off or demote your own admin account" }, 400);
        if (typeof b.active === "boolean")
          await env.DB.prepare("UPDATE users SET active = ?, sess_ver = sess_ver + 1 WHERE id = ?").bind(b.active ? 1 : 0, u.id).run();
        if (b.role === "admin" || b.role === "trader")
          await env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(b.role, u.id).run();
        if (b.password) {
          if (String(b.password).length < 8) return json({ error: "Password needs 8 or more characters" }, 400);
          const { salt, hash } = await hashPassword(String(b.password));
          await env.DB.prepare("UPDATE users SET pass = ?, salt = ?, sess_ver = sess_ver + 1 WHERE id = ?").bind(hash, salt, u.id).run();
        }
        if (b.capital !== undefined) {
          const cap = Number(b.capital);
          if (!(cap > 0 && cap <= 1e10)) return json({ error: "Capital must be a positive amount" }, 400);
          await env.DB.prepare("UPDATE users SET capital = ? WHERE id = ?").bind(cap, u.id).run();
        }
        const nu = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(u.id).first();
        return json({ user: publicUser(nu) });
      }

      // ---------- Zerodha connection ----------
      if (path === "/status") {
        const t = await getToken(env);
        return json({ connected: !!t, kiteUser: t && isAdmin ? t.user : null });
      }
      if (path === "/kite/start" && req.method === "POST") {
        if (!isAdmin) return adminOnly();
        const n = randHex(16);
        await env.KITE.put("nonce:" + n, String(me.id), { expirationTtl: 600 });
        return json({ url: `${url.origin}/kite/login?n=${n}` });
      }

      // ---------- Instruments and prices ----------
      if (path === "/instruments") {
        const ex = (url.searchParams.get("exchange") || "").toUpperCase();
        if (!EXCHANGES.includes(ex)) return json({ error: "Unknown exchange" }, 400);
        const t = await getToken(env);
        if (!t) return json({ error: "Zerodha not connected today", needConnect: true }, 409);
        const day = new Date(Date.now() + IST).toISOString().slice(0, 10);
        const cacheKey = `https://instruments.internal/${day}/${ex}`;
        let res = await caches.default.match(cacheKey);
        if (!res) {
          const r = await fetch(`${kiteBase(env)}/instruments/${ex}`, { headers: kiteHeaders(env, t) });
          if (r.status === 403) { await env.KITE.delete("token"); return json({ error: "Zerodha session ended", needConnect: true }, 409); }
          if (!r.ok) return json({ error: "Zerodha did not return the instrument list" }, 502);
          res = new Response(r.body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "max-age=21600" } });
          ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
        }
        return new Response(res.body, { headers: { ...cors, "Content-Type": "text/csv; charset=utf-8" } });
      }
      if (path === "/ltp") {
        const symbols = cleanSymbols(url.searchParams.get("symbols"));
        if (!symbols.length) return json({ error: "No valid symbols" }, 400);
        const r = await getPrices(env, symbols, true);
        if (r.error) return json(r, r.needConnect ? 409 : 502);
        ctx.waitUntil(runEngine(env, r.prices).catch(() => {}));
        // prices: last traded price; closes: previous day's close, for change and % change
        const prices = {}, closes = {};
        for (const s of symbols) if (r.prices[s] !== undefined) { prices[s] = r.prices[s]; closes[s] = r.closes[s]; }
        return json({ prices, closes, at: r.at, stale: !!r.stale });
      }

      // Intraday candles for the chart (BRD C4). Needs Kite historical data on the Kite Connect plan;
      // if Kite refuses, the desk draws the chart from live prices instead.
      if (path === "/candles") {
        const tok = url.searchParams.get("token") || "";
        const interval = ["minute", "5minute", "15minute"].includes(url.searchParams.get("interval")) ? url.searchParams.get("interval") : "minute";
        if (!/^\d{1,12}$/.test(tok)) return json({ error: "Bad instrument token" }, 400);
        const t = await getToken(env);
        if (!t) return json({ error: "Zerodha not connected today", needConnect: true }, 409);
        const ist = new Date(Date.now() + IST);
        const p = (n) => String(n).padStart(2, "0");
        const today = `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`;
        const from = new Date(Date.now() + IST - 4 * 86400_000).toISOString().slice(0, 10); // covers weekends
        const r = await fetch(`${kiteBase(env)}/instruments/historical/${tok}/${interval}?from=${from}+09:00:00&to=${today}+23:59:59`,
          { headers: kiteHeaders(env, t) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.status !== "success") return json({ error: d.message || "Historical data not available", unavailable: true }, 200);
        const candles = (d.data && d.data.candles) || [];
        // keep only the latest trading day
        const lastDay = candles.length ? String(candles[candles.length - 1][0]).slice(0, 10) : "";
        return json({ candles: candles.filter((c) => String(c[0]).startsWith(lastDay)).map((c) => [Date.parse(String(c[0]).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")), c[1], c[2], c[3], c[4]]) });
      }

      // ---------- Watchlists ----------
      if (path === "/watchlists" && req.method === "GET") {
        const { results } = await env.DB.prepare("SELECT idx, name, symbols FROM watchlists WHERE user_id = ? ORDER BY idx").bind(me.id).all();
        const lists = results.map((w) => ({ name: w.name, symbols: safeJson(w.symbols, []) }));
        return json({ lists: lists.length ? lists : [{ name: "Watchlist 1", symbols: [] }] });
      }
      if (path === "/watchlists" && req.method === "PUT") {
        const b = await body();
        const lists = (Array.isArray(b.lists) ? b.lists : []).slice(0, 5).map((l, i) => ({
          name: String(l.name || `Watchlist ${i + 1}`).slice(0, 30),
          symbols: cleanSymbols((Array.isArray(l.symbols) ? l.symbols : []).join(",")).slice(0, 250),
        }));
        if (!lists.length) return json({ error: "At least one watchlist is needed" }, 400);
        const st = [env.DB.prepare("DELETE FROM watchlists WHERE user_id = ?").bind(me.id)];
        lists.forEach((l, i) => st.push(env.DB.prepare("INSERT INTO watchlists (user_id, idx, name, symbols) VALUES (?, ?, ?, ?)")
          .bind(me.id, i, l.name, JSON.stringify(l.symbols))));
        await env.DB.batch(st);
        return json({ lists });
      }

      // ---------- Strategies ----------
      if (path === "/strategies" && req.method === "GET") {
        const all = isAdmin && url.searchParams.get("scope") === "all";
        const { results: strats } = await env.DB.prepare("SELECT * FROM strategies ORDER BY created_at").all();
        const { results: stats } = await env.DB.prepare(
          `SELECT strategy, COUNT(*) AS trades, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS wins, ROUND(SUM(pnl), 2) AS pnl
           FROM orders WHERE status = 'CLOSED' ${all ? "" : "AND user_id = ?"} GROUP BY strategy`)
          .bind(...(all ? [] : [me.id])).all();
        const { results: open } = await env.DB.prepare(
          `SELECT strategy, COUNT(*) AS n FROM orders WHERE status IN ('OPEN','PENDING') ${all ? "" : "AND user_id = ?"} GROUP BY strategy`)
          .bind(...(all ? [] : [me.id])).all();
        const by = Object.fromEntries(stats.map((s) => [s.strategy, s]));
        const op = Object.fromEntries(open.map((s) => [s.strategy, s.n]));
        const list = [{ id: "manual", name: "Manual", rules: "Trades you place yourself.", status: "active" }, ...strats]
          .map((s) => {
            const x = by[s.id] || { trades: 0, wins: 0, pnl: 0 };
            return { id: s.id, name: s.name, rules: s.rules, status: s.status, trades: x.trades, wins: x.wins,
              winRate: x.trades ? Math.round((x.wins / x.trades) * 1000) / 10 : null, pnl: x.pnl || 0, open: op[s.id] || 0 };
          });
        return json({ strategies: list });
      }
      if (path === "/admin/strategies" && req.method === "POST") {
        if (!isAdmin) return adminOnly();
        const b = await body();
        const name = String(b.name || "").trim().slice(0, 60);
        const rules = String(b.rules || "").trim().slice(0, 2000);
        const status = b.status === "paused" ? "paused" : "active";
        if (!name || !rules) return json({ error: "Name and rules are both needed (rules are shown to users)" }, 400);
        let id = String(b.id || "").trim();
        if (id) {
          if (id === "manual") return json({ error: "Manual can't be changed" }, 400);
          const r = await env.DB.prepare("UPDATE strategies SET name = ?, rules = ?, status = ? WHERE id = ?").bind(name, rules, status, id).run();
          if (!r.meta.changes) return json({ error: "Strategy not found" }, 404);
        } else {
          id = slug(name) + "-" + randHex(2);
          await env.DB.prepare("INSERT INTO strategies (id, name, rules, status, created_at) VALUES (?, ?, ?, ?, ?)")
            .bind(id, name, rules, status, nowIso()).run();
        }
        return json({ id });
      }

      // ---------- Orders and trades ----------
      if (path === "/orders" && req.method === "GET") {
        const all = isAdmin && url.searchParams.get("scope") === "all";
        const where = [], args = [];
        if (!all) { where.push("o.user_id = ?"); args.push(me.id); }
        const status = url.searchParams.get("status");
        if (status === "open") where.push("o.status = 'OPEN'");
        else if (status === "pending") where.push("o.status = 'PENDING'");
        else if (status === "closed") where.push("o.status IN ('CLOSED','CANCELLED')");
        const strategy = url.searchParams.get("strategy");
        if (strategy) { where.push("o.strategy = ?"); args.push(strategy); }
        const from = url.searchParams.get("from"), to = url.searchParams.get("to");
        if (/^\d{4}-\d{2}-\d{2}$/.test(from || "")) { where.push("o.created_at >= ?"); args.push(istDayStartIso(from)); }
        if (/^\d{4}-\d{2}-\d{2}$/.test(to || "")) { where.push("o.created_at < ?"); args.push(istDayStartIso(to, 1)); }
        const sql = `SELECT o.*, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id
          ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY o.id DESC LIMIT 1000`;
        const { results } = await env.DB.prepare(sql).bind(...args).all();
        return json({ orders: results });
      }
      if (path === "/orders" && req.method === "POST") {
        const b = await body();
        const o = await validateOrder(env, b);
        if (o.error) return json(o, 400);
        const t = await getToken(env);
        if (!t) return json({ error: "Live prices are off. The admin needs to connect Zerodha first.", needConnect: true }, 409);
        const pr = await getPrices(env, [o.symbol], false);
        if (pr.error) return json(pr, 502);
        const ltp = pr.prices[o.symbol];
        if (!(ltp > 0)) return json({ error: "No live price for this instrument right now" }, 409);
        const ref = o.otype === "LIMIT" ? o.limit : ltp;
        const se = checkExits(o.side, ref, o.sl, o.target);
        if (se) return json({ error: se }, 400);
        const now = Date.now();
        const exch = o.symbol.split(":")[0];
        const marketable = o.otype === "MARKET" || (o.side === "BUY" ? ltp <= o.limit : ltp >= o.limit);
        const fill = o.otype === "MARKET" ? ltp : (o.side === "BUY" ? Math.min(ltp, o.limit) : Math.max(ltp, o.limit));
        const res = await env.DB.prepare(
          `INSERT INTO orders (user_id, symbol, side, qty, lot, strategy, otype, limit_price, sl, target, product, status,
             entry_price, entry_at, expires_at, squareoff_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(me.id, o.symbol, o.side, o.qty, o.lot, o.strategy, o.otype, o.limit, o.sl, o.target, o.product,
            marketable ? "OPEN" : "PENDING", marketable ? fill : null, marketable ? nowIso() : null,
            marketable ? null : new Date(nextAt(now, exch, 2)).toISOString(),
            marketable && o.product === "MIS" ? new Date(nextAt(now, exch, 0)).toISOString() : null, nowIso()).run();
        const id = res.meta.last_row_id;
        await logEvent(env, me.id, id, marketable
          ? `${o.side} ${o.qty} ${o.symbol} filled at ${fmt(fill)}`
          : `${o.side} ${o.qty} ${o.symbol} limit ${fmt(o.limit)} placed`);
        const row = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
        return json({ order: row });
      }
      if (path === "/orders/modify" && req.method === "POST") {
        const b = await body();
        const row = await ownOrder(env, me, b.id);
        if (!row || !["OPEN", "PENDING"].includes(row.status)) return json({ error: "Only open trades and pending orders can be changed" }, 400);
        const sl = optPrice(b.sl), target = optPrice(b.target);
        if (sl === false || target === false) return json({ error: "Stop loss and target must be prices above 0, or empty" }, 400);
        let limit = row.limit_price;
        if (row.status === "PENDING" && b.limit !== undefined) {
          limit = optPrice(b.limit);
          if (!limit) return json({ error: "Limit price must be above 0" }, 400);
        }
        let ref = row.status === "OPEN" ? null : limit;
        if (row.status === "OPEN") {
          const pr = await getPrices(env, [row.symbol], false);
          ref = pr.prices ? pr.prices[row.symbol] : null;
          if (!(ref > 0)) return json({ error: "No live price right now, so the new levels can't be checked" }, 409);
        }
        const se = checkExits(row.side, ref, sl, target);
        if (se) return json({ error: se + " (current price " + fmt(ref) + ")" }, 400);
        const r = await env.DB.prepare(`UPDATE orders SET sl = ?, target = ?, limit_price = ? WHERE id = ? AND status = ?`)
          .bind(sl, target, limit, row.id, row.status).run();
        if (!r.meta.changes) return json({ error: "This order just changed. Please refresh." }, 409);
        await logEvent(env, me.id, row.id, `Changed ${row.symbol}: SL ${sl ? fmt(sl) : "none"}, target ${target ? fmt(target) : "none"}`);
        return json({ order: await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(row.id).first() });
      }
      if (path === "/orders/exit" && req.method === "POST") {
        const b = await body();
        const row = await ownOrder(env, me, b.id);
        if (!row || row.status !== "OPEN") return json({ error: "This trade is not open" }, 400);
        const pr = await getPrices(env, [row.symbol], false);
        const ltp = pr.prices ? pr.prices[row.symbol] : null;
        if (!(ltp > 0)) return json({ error: pr.error || "No live price right now, so the trade can't be exited" }, 409);
        const ok = await closeTrade(env, row, ltp, "Manual exit");
        if (!ok) return json({ error: "This trade was already closed" }, 409);
        return json({ order: await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(row.id).first() });
      }
      if (path === "/orders/cancel" && req.method === "POST") {
        const b = await body();
        const row = await ownOrder(env, me, b.id);
        if (!row || row.status !== "PENDING") return json({ error: "Only pending orders can be cancelled" }, 400);
        const r = await env.DB.prepare("UPDATE orders SET status = 'CANCELLED', exit_reason = 'Cancelled', exit_at = ? WHERE id = ? AND status = 'PENDING'")
          .bind(nowIso(), row.id).run();
        if (!r.meta.changes) return json({ error: "This order was already filled or cancelled" }, 409);
        await logEvent(env, me.id, row.id, `Cancelled ${row.side} ${row.qty} ${row.symbol} limit ${fmt(row.limit_price)}`);
        return json({ ok: true });
      }

      // ---------- Summary and activity ----------
      if (path === "/summary") {
        const all = isAdmin && url.searchParams.get("scope") === "all";
        const f = all ? "" : "AND user_id = ?";
        const a = all ? [] : [me.id];
        const day = istDayStartIso(new Date(Date.now() + IST).toISOString().slice(0, 10));
        const s = await env.DB.prepare(
          `SELECT COUNT(*) AS closed, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS wins, ROUND(COALESCE(SUM(pnl),0), 2) AS booked,
             ROUND(COALESCE(SUM(CASE WHEN exit_at >= ? THEN pnl ELSE 0 END),0), 2) AS bookedToday
           FROM orders WHERE status = 'CLOSED' ${f}`).bind(day, ...a).first();
        const capital = all
          ? (await env.DB.prepare("SELECT COALESCE(SUM(capital),0) AS c FROM users WHERE active = 1").first()).c
          : me.capital;
        return json({ capital, closed: s.closed || 0, wins: s.wins || 0, booked: s.booked || 0, bookedToday: s.bookedToday || 0,
          winRate: s.closed ? Math.round(((s.wins || 0) / s.closed) * 1000) / 10 : null });
      }
      if (path === "/activity") {
        const { results } = await env.DB.prepare("SELECT at, text, order_id FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 30").bind(me.id).all();
        return json({ events: results });
      }

      return json({ ok: true, service: "TrustAlpha Capital desk (paper trading)" });
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },

  // Cron Trigger: runs the order engine every minute, even when no one has the desk open.
  async scheduled(event, env, ctx) {
    if (!env.DB || !env.KITE) return;
    await ensureSchema(env);
    ctx.waitUntil(runEngine(env, null));
  },
};

// ======================================================================
// Order engine: fills limit orders, fires SL / target, squares off intraday, expires day orders.
// Every update is conditional on the row's current status, so two runs at once can't double-close.
// ======================================================================
let lastEngineRun = 0;
async function runEngine(env, knownPrices) {
  const now = Date.now();
  if (knownPrices && now - lastEngineRun < 2000) return;
  lastEngineRun = now;
  const { results: rows } = await env.DB.prepare("SELECT * FROM orders WHERE status IN ('PENDING','OPEN')").all();
  if (!rows.length) return;
  const nowIsoS = new Date(now).toISOString();

  // Day orders that never filled expire at market close (no price needed)
  for (const r of rows.filter((x) => x.status === "PENDING" && x.expires_at && x.expires_at <= nowIsoS)) {
    const u = await env.DB.prepare("UPDATE orders SET status = 'CANCELLED', exit_reason = 'Expired at market close', exit_at = ? WHERE id = ? AND status = 'PENDING'")
      .bind(nowIsoS, r.id).run();
    if (u.meta.changes) await logEvent(env, r.user_id, r.id, `Limit order ${r.side} ${r.qty} ${r.symbol} expired at market close`);
    r.status = "DONE";
  }
  const live = rows.filter((x) => x.status === "PENDING" || x.status === "OPEN");
  if (!live.length) return;

  const prices = { ...(knownPrices || {}) };
  const need = [...new Set(live.map((x) => x.symbol))].filter((s) => prices[s] === undefined);
  if (need.length) {
    const r = await getPrices(env, need, true);
    if (r.prices) Object.assign(prices, r.prices);
  }

  for (const r of live) {
    const ltp = prices[r.symbol];
    if (!(ltp > 0)) continue;
    if (r.status === "PENDING") {
      const hit = r.side === "BUY" ? ltp <= r.limit_price : ltp >= r.limit_price;
      if (!hit) continue;
      const fill = r.limit_price;
      const exch = r.symbol.split(":")[0];
      const sq = r.product === "MIS" ? new Date(nextAt(now, exch, 0)).toISOString() : null;
      const u = await env.DB.prepare("UPDATE orders SET status = 'OPEN', entry_price = ?, entry_at = ?, squareoff_at = ? WHERE id = ? AND status = 'PENDING'")
        .bind(fill, nowIsoS, sq, r.id).run();
      if (u.meta.changes) await logEvent(env, r.user_id, r.id, `Limit ${r.side} ${r.qty} ${r.symbol} filled at ${fmt(fill)}`);
      continue;
    }
    // OPEN
    const long = r.side === "BUY";
    if (r.sl && (long ? ltp <= r.sl : ltp >= r.sl)) { await closeTrade(env, r, ltp, "Stop loss hit"); continue; }
    if (r.target && (long ? ltp >= r.target : ltp <= r.target)) { await closeTrade(env, r, ltp, "Target hit"); continue; }
    if (r.squareoff_at && r.squareoff_at <= nowIsoS) { await closeTrade(env, r, ltp, "Intraday auto square-off"); continue; }
  }
}

async function closeTrade(env, r, price, reason) {
  const pnl = round2((r.side === "BUY" ? price - r.entry_price : r.entry_price - price) * r.qty);
  const u = await env.DB.prepare("UPDATE orders SET status = 'CLOSED', exit_price = ?, exit_at = ?, exit_reason = ?, pnl = ? WHERE id = ? AND status = 'OPEN'")
    .bind(price, nowIso(), reason, pnl, r.id).run();
  if (!u.meta.changes) return false;
  await logEvent(env, r.user_id, r.id, `${reason}: ${r.symbol} closed at ${fmt(price)}, P&L ${pnl >= 0 ? "+" : ""}${fmt(pnl)}`);
  return true;
}

// ======================================================================
// Prices from Kite (quote/ohlc: last price + previous close), with a short in-memory cache so many users polling at once
// make few calls (Kite allows about 1 quote call per second).
// ======================================================================
const priceCache = new Map(); // symbol -> { p, t }
let engineSymbols = { list: [], t: 0 };
async function getPrices(env, symbols, includeEngine) {
  const now = Date.now();
  let want = [...symbols];
  if (includeEngine) {
    if (now - engineSymbols.t > 5000) {
      const { results } = await env.DB.prepare("SELECT DISTINCT symbol FROM orders WHERE status IN ('PENDING','OPEN')").all();
      engineSymbols = { list: results.map((r) => r.symbol), t: now };
    }
    want = [...new Set([...want, ...engineSymbols.list])];
  }
  const fresh = (s) => { const c = priceCache.get(s); return c && now - c.t < 900; };
  const fetchList = want.filter((s) => !fresh(s));
  const out = { prices: {}, at: new Date(now).toISOString() };
  if (fetchList.length) {
    const t = await getToken(env);
    if (!t) return { error: "Zerodha not connected today", needConnect: true };
    for (let i = 0; i < fetchList.length; i += 500) {
      const part = fetchList.slice(i, i + 500);
      const q = part.map((x) => "i=" + encodeURIComponent(x)).join("&");
      const r = await fetch(`${kiteBase(env)}/quote/ohlc?${q}`, { headers: kiteHeaders(env, t) });
      if (r.status === 403) { await env.KITE.delete("token"); return { error: "Zerodha session ended", needConnect: true }; }
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.status !== "success") { out.stale = true; continue; } // e.g. rate limited: fall back to cached prices
      for (const [k, v] of Object.entries(d.data || {})) priceCache.set(k, { p: v.last_price, c: v.ohlc ? v.ohlc.close : null, t: now });
    }
  }
  out.closes = {};
  for (const s of want) { const c = priceCache.get(s); if (c) { out.prices[s] = c.p; out.closes[s] = c.c; } }
  if (out.stale && !Object.keys(out.prices).length) return { error: "Zerodha did not return prices" };
  return out;
}

// ======================================================================
// Validation
// ======================================================================
async function validateOrder(env, b) {
  const symbol = String(b.symbol || "").trim().toUpperCase();
  if (!SYMBOL_RE.test(symbol)) return { error: "Unknown instrument" };
  const side = b.side === "SELL" ? "SELL" : b.side === "BUY" ? "BUY" : null;
  if (!side) return { error: "Pick Buy or Sell" };
  const qty = Number(b.qty), lot = Number(b.lot || 1);
  if (!Number.isInteger(lot) || lot < 1 || lot > 100000) return { error: "Bad lot size" };
  if (!Number.isInteger(qty) || qty < 1 || qty > 1000000) return { error: "Quantity must be a whole number above 0" };
  if (qty % lot) return { error: `Quantity must be a multiple of the lot size (${lot})` };
  const otype = b.otype === "LIMIT" ? "LIMIT" : "MARKET";
  const limit = otype === "LIMIT" ? optPrice(b.limit) : null;
  if (otype === "LIMIT" && !limit) return { error: "Enter a limit price above 0" };
  const sl = optPrice(b.sl), target = optPrice(b.target);
  if (sl === false || target === false) return { error: "Stop loss and target must be prices above 0, or empty" };
  const product = b.product === "NRML" ? "NRML" : "MIS";
  const strategy = String(b.strategy || "manual");
  if (strategy !== "manual") {
    const s = await env.DB.prepare("SELECT status FROM strategies WHERE id = ?").bind(strategy).first();
    if (!s) return { error: "Unknown strategy" };
    if (s.status !== "active") return { error: "This strategy is paused" };
  }
  return { symbol, side, qty, lot, otype, limit, sl, target, product, strategy };
}
function checkExits(side, ref, sl, target) {
  if (!(ref > 0)) return null;
  if (side === "BUY") {
    if (sl && sl >= ref) return "For a buy, stop loss must be below the price";
    if (target && target <= ref) return "For a buy, target must be above the price";
  } else {
    if (sl && sl <= ref) return "For a sell, stop loss must be above the price";
    if (target && target >= ref) return "For a sell, target must be below the price";
  }
  return null;
}
function optPrice(v) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return n > 0 && n < 1e8 ? round2(n) : false;
}
function checkNewUser(b) {
  if (!String(b.name || "").trim()) return "Enter a name";
  if (!EMAIL_RE.test(String(b.email || "").trim())) return "Enter a valid email";
  if (String(b.password || "").length < 8) return "Password needs 8 or more characters";
  return null;
}
function cleanSymbols(s) {
  return [...new Set(String(s || "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => SYMBOL_RE.test(x)))].slice(0, 500);
}
async function ownOrder(env, me, id) {
  return env.DB.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").bind(Number(id), me.id).first();
}

// ======================================================================
// Users and sessions
// ======================================================================
async function createUser(env, name, email, password, role) {
  const { salt, hash } = await hashPassword(String(password));
  const r = await env.DB.prepare("INSERT INTO users (email, name, role, pass, salt, active, capital, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)")
    .bind(String(email).trim().toLowerCase(), String(name).trim().slice(0, 60), role, hash, salt, DEFAULT_CAPITAL, nowIso()).run();
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(r.meta.last_row_id).first();
}
function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, active: !!u.active, capital: u.capital, created_at: u.created_at };
}
function sessionKey(env) { return `${env.SITE_PASSWORD}|${env.KITE_API_SECRET}|desk-v2`; }
async function makeSession(env, u) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600;
  const payload = `${u.id}.${u.sess_ver || 0}.${exp}`;
  return `${payload}.${await hmac(sessionKey(env), payload)}`;
}
async function currentUser(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer (\d+)\.(\d+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!m || Number(m[3]) < Date.now() / 1000) return null;
  if (!(await safeEqual(m[4], await hmac(sessionKey(env), `${m[1]}.${m[2]}.${m[3]}`)))) return null;
  const u = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(Number(m[1])).first();
  if (!u || !u.active || String(u.sess_ver || 0) !== m[2]) return null;
  return u;
}
async function hashPassword(pw, saltHex) {
  const salt = saltHex || randHex(16);
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return { salt, hash: hex(bits) };
}
async function checkPassword(pw, salt, hash) {
  const h = await hashPassword(pw, salt);
  return safeEqual(h.hash, hash);
}

// ======================================================================
// Database
// ======================================================================
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'trader', pass TEXT NOT NULL, salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      capital REAL NOT NULL DEFAULT ${DEFAULT_CAPITAL}, sess_ver INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, symbol TEXT NOT NULL,
      side TEXT NOT NULL, qty INTEGER NOT NULL, lot INTEGER NOT NULL DEFAULT 1, strategy TEXT NOT NULL DEFAULT 'manual',
      otype TEXT NOT NULL, limit_price REAL, sl REAL, target REAL, product TEXT NOT NULL DEFAULT 'MIS', status TEXT NOT NULL,
      entry_price REAL, entry_at TEXT, exit_price REAL, exit_at TEXT, exit_reason TEXT, pnl REAL,
      expires_at TEXT, squareoff_at TEXT, created_at TEXT NOT NULL)`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS orders_status ON orders (status)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, id)"),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS watchlists (user_id INTEGER NOT NULL, idx INTEGER NOT NULL, name TEXT NOT NULL,
      symbols TEXT NOT NULL, PRIMARY KEY (user_id, idx))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS strategies (id TEXT PRIMARY KEY, name TEXT NOT NULL, rules TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, order_id INTEGER,
      at TEXT NOT NULL, text TEXT NOT NULL)`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS events_user ON events (user_id, id)"),
  ]);
  schemaReady = true;
}
async function logEvent(env, userId, orderId, text) {
  await env.DB.prepare("INSERT INTO events (user_id, order_id, at, text) VALUES (?, ?, ?, ?)").bind(userId, orderId, nowIso(), text).run();
}

// ======================================================================
// Kite helpers and time
// ======================================================================
function kiteBase(env) { return env.KITE_API_BASE || "https://api.kite.trade"; }
function kiteHeaders(env, t) { return { "X-Kite-Version": "3", Authorization: `token ${env.KITE_API_KEY}:${t.access}` }; }
async function getToken(env) {
  const v = await env.KITE.get("token");
  return v ? JSON.parse(v) : null;
}
// Kite tokens expire at 6 AM IST the next day.
function secondsUntilNext6amIST() {
  const now = Date.now();
  const ist = new Date(now + IST);
  let next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 6, 0, 0) - IST;
  if (next <= now) next += 24 * 3600_000;
  return Math.max(60, Math.floor((next - now) / 1000));
}
// Next weekday time (IST) strictly after fromMs at the exchange's square-off (k=0) or close (k=2) time.
// Exchange holidays are not known here; on a holiday nothing trades, so this only delays expiry by a day.
function nextAt(fromMs, exch, k) {
  const s = SESSIONS[exch] || SESSIONS.NSE;
  const d = new Date(fromMs + IST);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), s[k], s[k + 1]) - IST;
  for (let i = 0; i < 10; i++, t += 86400_000) {
    const wd = new Date(t + IST).getUTCDay();
    if (t > fromMs && wd !== 0 && wd !== 6) return t;
  }
  return t;
}
function istDayStartIso(day, addDays = 0) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + addDays) - IST).toISOString();
}
const nowIso = () => new Date().toISOString();
const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "strategy";
const safeJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

// ---------- crypto helpers ----------
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function sha256hex(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256hex(a), sha256hex(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
