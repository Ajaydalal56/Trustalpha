/* The helper behind the trading desk's home screen app.
   It saves NOTHING on the phone: no pages, no prices, no logins. Prices come from another address and never pass through here.
   It does two things, only when the desk itself is being opened:
   1. asks the website for the newest version of the page, so the app is never stuck on an old one;
   2. shows a plain "No internet" page when the phone is offline. */
const OFFLINE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#ffffff"><title>No internet, Trust Alpha</title>
<style>body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;text-align:center;background:#fff;color:#1a1712;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}main{padding:24px;max-width:340px}h1{font-size:24px;line-height:1.2;margin:0 0 8px}p{margin:0 0 20px;color:#655f54}button{min-height:48px;padding:0 28px;border:0;border-radius:8px;background:#e3b04b;color:#1a1712;font:600 16px system-ui,-apple-system,sans-serif}</style></head>
<body><main><h1>No internet</h1><p>The trading desk needs the internet for live prices. Check your connection, then try again.</p><button onclick="location.reload()">Try again</button></main><script>addEventListener("online",()=>location.reload())</script></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return; // everything else goes straight to the internet
  e.respondWith(fetch(e.request, { cache: "no-cache" }).catch(() => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});
