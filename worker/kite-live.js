// TrustAlpha live prices – Cloudflare Worker (Zerodha Kite Connect)
// Keeps the Kite API secret and the daily access token on the server.
// Only people who log in on trustalpha.in/live.html see prices.
//
// Needs, in Cloudflare (Worker > Settings):
//   Secrets:  KITE_API_KEY, KITE_API_SECRET, SITE_PASSWORD
//   Binding:  a KV namespace with variable name KITE
// Kite developer console > Redirect URL:  https://<this worker>/kite/callback

const SITE = "https://trustalpha.in";
const ALLOWED_ORIGINS = ["https://trustalpha.in", "https://www.trustalpha.in"];
const SESSION_HOURS = 12;
const KITE_API = "https://api.kite.trade";
const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "MCX", "CDS", "BCD", "NCO"];
const SYMBOL_RE = /^(NSE|BSE|NFO|BFO|MCX|CDS|BCD|NCO):[A-Z0-9&\-. ]{1,60}$/;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
    const back = (q) => Response.redirect(`${SITE}/live.html?${q}`, 302);

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(req.url);

    try {
      const missing = ["KITE_API_KEY", "KITE_API_SECRET", "SITE_PASSWORD"].filter((k) => !env[k]);
      if (!env.KITE) missing.push("KV binding KITE");
      if (missing.length) return json({ error: "Server setup missing: " + missing.join(", ") }, 500);

      // 1. Password login on the site
      if (url.pathname === "/login" && req.method === "POST") {
        const body = await req.json().catch(() => ({}));
        if (!(await safeEqual(String(body.password || ""), env.SITE_PASSWORD)))
          return json({ error: "Wrong password" }, 401);
        const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600;
        return json({ session: `${exp}.${await hmac(sessionKey(env), String(exp))}`, expires: exp });
      }

      // 2. Is Zerodha connected for today?
      if (url.pathname === "/status") {
        if (!(await checkSession(req.headers.get("Authorization"), env))) return json({ error: "Please log in again" }, 401);
        const t = await getToken(env);
        return json({ connected: !!t, user: t ? t.user : null });
      }

      // 3. Start the daily Zerodha login (opened as a normal link from the site)
      if (url.pathname === "/kite/login") {
        const s = url.searchParams.get("s") || "";
        if (!(await checkSession("Bearer " + s, env))) return back("error=login");
        const params = encodeURIComponent(`s=${s}`);
        return Response.redirect(
          `https://kite.zerodha.com/connect/login?v=3&api_key=${encodeURIComponent(env.KITE_API_KEY)}&redirect_params=${params}`, 302);
      }

      // 4. Zerodha sends the user back here with a request_token
      if (url.pathname === "/kite/callback") {
        const s = url.searchParams.get("s") || "";
        const rt = url.searchParams.get("request_token");
        if (!(await checkSession("Bearer " + s, env))) return back("error=login");
        if (url.searchParams.get("status") !== "success" || !rt) return back("error=zerodha");
        const checksum = await sha256hex(env.KITE_API_KEY + rt + env.KITE_API_SECRET);
        const r = await fetch(`${KITE_API}/session/token`, {
          method: "POST",
          headers: { "X-Kite-Version": "3", "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ api_key: env.KITE_API_KEY, request_token: rt, checksum }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.data || !d.data.access_token) return back("error=zerodha");
        await env.KITE.put("token", JSON.stringify({ access: d.data.access_token, user: d.data.user_id || "" }),
          { expirationTtl: secondsUntilNext6amIST() });
        return back("connected=1");
      }

      // 5. Full instrument list for one exchange (CSV straight from Kite, cached for the day)
      if (url.pathname === "/instruments" && req.method === "GET") {
        if (!(await checkSession(req.headers.get("Authorization"), env))) return json({ error: "Please log in again" }, 401);
        const ex = (url.searchParams.get("exchange") || "").toUpperCase();
        if (!EXCHANGES.includes(ex)) return json({ error: "Unknown exchange" }, 400);
        const t = await getToken(env);
        if (!t) return json({ error: "Zerodha not connected today", needConnect: true }, 409);
        const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
        const cacheKey = `https://instruments.internal/${day}/${ex}`;
        let res = await caches.default.match(cacheKey);
        if (!res) {
          const r = await fetch(`${KITE_API}/instruments/${ex}`, {
            headers: { "X-Kite-Version": "3", Authorization: `token ${env.KITE_API_KEY}:${t.access}` },
          });
          if (r.status === 403) { await env.KITE.delete("token"); return json({ error: "Zerodha session ended", needConnect: true }, 409); }
          if (!r.ok) return json({ error: "Zerodha did not return the instrument list" }, 502);
          res = new Response(r.body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "max-age=21600" } });
          ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
        }
        return new Response(res.body, { headers: { ...cors, "Content-Type": "text/csv; charset=utf-8" } });
      }

      // 6. Prices
      if (url.pathname === "/ltp" && req.method === "GET") {
        if (!(await checkSession(req.headers.get("Authorization"), env))) return json({ error: "Please log in again" }, 401);
        const symbols = (url.searchParams.get("symbols") || "")
          .split(",").map((x) => x.trim().toUpperCase())
          .filter((x) => SYMBOL_RE.test(x)).slice(0, 500);
        if (!symbols.length) return json({ error: "No valid symbols" }, 400);
        const t = await getToken(env);
        if (!t) return json({ error: "Zerodha not connected today", needConnect: true }, 409);
        const q = symbols.map((x) => "i=" + encodeURIComponent(x)).join("&");
        const r = await fetch(`${KITE_API}/quote/ltp?${q}`, {
          headers: { "X-Kite-Version": "3", Authorization: `token ${env.KITE_API_KEY}:${t.access}` },
        });
        const d = await r.json().catch(() => ({}));
        if (r.status === 403) { await env.KITE.delete("token"); return json({ error: "Zerodha session ended", needConnect: true }, 409); }
        if (!r.ok || d.status !== "success") return json({ error: d.message || "Zerodha did not return prices" }, 502);
        const prices = {};
        for (const [k, v] of Object.entries(d.data || {})) prices[k] = v.last_price;
        return json({ prices, at: new Date().toISOString() });
      }

      return json({ ok: true, service: "TrustAlpha live prices" });
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};

async function getToken(env) {
  const v = await env.KITE.get("token");
  return v ? JSON.parse(v) : null;
}

// Kite tokens expire at 6 AM IST the next day.
function secondsUntilNext6amIST() {
  const now = Date.now();
  const ist = new Date(now + 5.5 * 3600_000);
  let next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 6, 0, 0) - 5.5 * 3600_000;
  if (next <= now) next += 24 * 3600_000;
  return Math.max(60, Math.floor((next - now) / 1000));
}

// ---------- site sessions ----------
function sessionKey(env) { return `${env.SITE_PASSWORD}|${env.KITE_API_SECRET}`; }
async function checkSession(header, env) {
  const m = (header || "").match(/^Bearer (\d+)\.([0-9a-f]{64})$/);
  if (!m || Number(m[1]) < Date.now() / 1000) return false;
  return safeEqual(m[2], await hmac(sessionKey(env), m[1]));
}

// ---------- crypto helpers ----------
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
