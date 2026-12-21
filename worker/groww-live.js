// TrustAlpha live prices – Cloudflare Worker
// Keeps the Groww API key on the server. Only people who log in on trustalpha.in see prices.
//
// Secrets to add in Cloudflare (Settings > Variables and Secrets, type "Secret"):
//   GROWW_API_KEY     – your Groww API key
//   GROWW_API_SECRET  – your Groww API secret
//   SITE_PASSWORD     – the password people type on trustalpha.in/live.html

const ALLOWED_ORIGINS = ["https://trustalpha.in", "https://www.trustalpha.in"];
const SESSION_HOURS = 12;
const GROWW = "https://api.groww.in";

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

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(req.url);

    try {
      if (!env.GROWW_API_KEY || !env.GROWW_API_SECRET || !env.SITE_PASSWORD)
        return json({ error: "Server is missing its secrets. Add GROWW_API_KEY, GROWW_API_SECRET and SITE_PASSWORD." }, 500);

      if (url.pathname === "/login" && req.method === "POST") {
        const body = await req.json().catch(() => ({}));
        if (!(await safeEqual(String(body.password || ""), env.SITE_PASSWORD)))
          return json({ error: "Wrong password" }, 401);
        const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600;
        return json({ session: `${exp}.${await hmac(sessionKey(env), String(exp))}`, expires: exp });
      }

      if (url.pathname === "/ltp" && req.method === "GET") {
        if (!(await checkSession(req, env))) return json({ error: "Please log in again" }, 401);
        const symbols = (url.searchParams.get("symbols") || "")
          .split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^(NSE|BSE)_[A-Z0-9&\-]+$/.test(s)).slice(0, 50);
        const segment = url.searchParams.get("segment") === "FNO" ? "FNO" : "CASH";
        if (!symbols.length) return json({ error: "No valid symbols" }, 400);

        const token = await growwToken(env, ctx);
        const q = new URLSearchParams({ segment, exchange_symbols: symbols.join(",") });
        const r = await fetch(`${GROWW}/v1/live-data/ltp?${q}`, {
          headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "X-API-VERSION": "1.0" },
        });
        const data = await r.json().catch(() => ({}));
        if (r.status === 401 || r.status === 403) await dropToken();
        if (!r.ok || data.status !== "SUCCESS") return json({ error: "Groww did not return prices", detail: data }, 502);
        return json({ prices: data.payload, at: new Date().toISOString() });
      }

      return json({ ok: true, service: "TrustAlpha live prices" });
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};

// ---------- Groww access token (cached so we stay under 150 token calls a day) ----------
const TOKEN_CACHE_URL = "https://token-cache.internal/groww";
let memToken = null;

async function growwToken(env, ctx) {
  const now = Date.now();
  if (memToken && memToken.exp > now + 60_000) return memToken.token;
  const cached = await caches.default.match(TOKEN_CACHE_URL);
  if (cached) {
    const t = await cached.json();
    if (t.exp > now + 60_000) { memToken = t; return t.token; }
  }
  const timestamp = String(Math.floor(now / 1000));
  const checksum = await sha256hex(env.GROWW_API_SECRET + timestamp);
  const r = await fetch(`${GROWW}/v1/token/api/access`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GROWW_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ key_type: "approval", checksum, timestamp }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.token)
    throw new Error("Could not get a Groww token. Approve the API key for today on Groww's API Keys page, then try again.");
  const exp = d.expiry ? Date.parse(d.expiry) : now + 6 * 3600_000;
  memToken = { token: d.token, exp };
  const ttl = Math.max(60, Math.floor((exp - now) / 1000));
  ctx.waitUntil(caches.default.put(TOKEN_CACHE_URL,
    new Response(JSON.stringify(memToken), { headers: { "Cache-Control": `max-age=${ttl}` } })));
  return d.token;
}
async function dropToken() { memToken = null; await caches.default.delete(TOKEN_CACHE_URL); }

// ---------- sessions ----------
function sessionKey(env) { return `${env.SITE_PASSWORD}|${env.GROWW_API_SECRET}`; }
async function checkSession(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer (\d+)\.([0-9a-f]+)$/);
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
