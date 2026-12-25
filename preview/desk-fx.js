/* The moving parts of the new desk looks. It only watches the page the desk draws and never changes how the desk works. */
(() => {
  "use strict";
  const root = document.documentElement, LOOK = root.dataset.look, $ = (id) => document.getElementById(id), calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const now = () => (window.DEMO ? DEMO.now() : Date.now()), wide = () => innerWidth > 980, EASE = "cubic-bezier(.7,0,.2,1)";
  const go = (el, frames, ms, o = {}) => (calm || !el ? null : el.animate(frames, { duration: ms, easing: EASE, ...o }));
  const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  root.classList.add("fx");

  // ---------- Numbers that move ----------
  const isNum = (c) => c >= "0" && c <= "9";
  function rollCell(box, c) { // A: a digit rolls to the next one
    if (isNum(c)) { if (!box.roll) { box.className = "rd"; box.innerHTML = "<i>" + [..."0123456789"].map((d) => `<b>${d}</b>`).join("") + "</i>"; box.roll = 1; } box.firstChild.style.transform = `translateY(${-c * 10}%)`; }
    else { box.roll = 0; box.className = ""; box.textContent = c; }
  }
  function flipCell(box, c, tint) { // C: a split flap falls over
    if (!box.t) { box.className = "fl"; box.innerHTML = '<i class="t"><b></b></i><i class="b"><b></b></i>'; [box.t, box.b] = box.children; }
    box.classList.toggle("p", ",.".includes(c));
    const old = box.dataset.c || " "; box.dataset.c = c; if (old === c) return;
    const set = (el, x) => (el.firstChild.textContent = x);
    box.querySelectorAll(".x").forEach((e) => e.remove()); set(box.t, c);
    if (calm || box.offsetParent === null) return set(box.b, c);
    set(box.b, old);
    const top = box.t.cloneNode(true), low = box.b.cloneNode(true); top.classList.add("x"); low.classList.add("x"); set(top, old); set(low, c); top.style.zIndex = low.style.zIndex = 2; box.append(top, low);
    top.animate([{ transform: "rotateX(0)" }, { transform: "rotateX(-90deg)" }], { duration: 130, easing: "ease-in", fill: "forwards" });
    low.animate([{ transform: "rotateX(90deg)" }, { transform: "rotateX(0)" }], { duration: 150, delay: 130, easing: "ease-out", fill: "both" }).onfinish = () => { set(box.b, box.dataset.c); top.remove(); low.remove(); };
  }
  function tickCell(box, c, tint) { // B: only the digits that changed light up
    if (box.textContent === c) return; const first = !box.textContent; box.textContent = c;
    if (!first) go(box, [{ background: tint, color: "#fff" }, { background: "transparent" }], 850, { easing: "ease-out" });
  }
  const cell = { a: rollCell, b: tickCell, c: flipCell }[LOOK];
  function write(host, text, cls) {
    if (host.dataset.v === text && host.className === "fxn " + cls) return;
    const val = (s) => parseFloat(String(s).replace(/[−-]/, "-").replace(/[^\d.-]/g, "")), up = val(text) >= val(host.dataset.v), tint = up ? "var(--up)" : "var(--down)";
    host.dataset.v = text; host.className = "fxn " + cls; const n = text.length;
    while (host.children.length > n) host.firstChild.remove(); while (host.children.length < n) host.prepend(make("span"));
    [...text].forEach((c, i) => cell(host.children[i], c, tint)); // cells are matched from the right, so 999 to 1,000 only adds one
  }
  function mirror(src) {
    if (!src) return; let h = src.nextElementSibling;
    if (!h || !h.classList.contains("fxn")) { h = make("span", "fxn"); h.setAttribute("aria-hidden", "true"); src.after(h); }
    write(h, src.textContent.trim(), (src.className.match(/\b(up|down)\b/) || [""])[0]);
  }
  const watch = (el, fn, opt = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class"] }) => { if (!el) return; new MutationObserver(fn).observe(el, opt); fn(); };
  ["cPx", "kTot", "gTot"].forEach((id) => watch($(id), () => mirror($(id))));
  watch($("wl"), () => $("wl").querySelectorAll(".px").forEach(mirror), { childList: true, subtree: true });

  // ---------- Charts: drawn from left to right when opened, then a live dot on the newest price ----------
  let fresh = true, lastY = null;
  watch($("chartBox"), () => {
    const box = $("chartBox"), svg = box.querySelector("svg"); if (!svg) { fresh = true; lastY = null; return; }
    const line = svg.querySelector('line[stroke-opacity=".25"]'), bars = svg.querySelectorAll('rect[fill^="var(--"]:not([rx])'), bar = bars[bars.length - 1]; if (!line || !bar) return;
    const y = +line.getAttribute("y1"), x = +bar.getAttribute("x") + +bar.getAttribute("width") / 2, x2 = +line.getAttribute("x2"), col = bar.getAttribute("fill"), add = (h) => svg.insertAdjacentHTML("beforeend", h);
    line.setAttribute("stroke-opacity", ".5"); line.setAttribute("stroke-dasharray", "2 4");
    add(`<g class="now"><circle class="live-ring" cx="${x}" cy="${y}" r="4" fill="${col}"/><circle cx="${x}" cy="${y}" r="3.5" fill="${col}" stroke="var(--cd)" stroke-width="1.5"/><rect x="${x2 + 2}" y="${y - 10}" width="92" height="20" rx="3" fill="${col}"/><text x="${x2 + 8}" y="${y + 4}" font-size="12" font-weight="600" fill="var(--cd)">${$("cPx").textContent}</text></g>`);
    if (fresh) { fresh = false; go(box, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], 900); }
    else if (lastY != null && Math.abs(lastY - y) < 60) go(svg.querySelector(".now"), [{ transform: `translateY(${lastY - y}px)` }, { transform: "none" }], 350, { easing: "ease-out" });
    lastY = y;
  }, { childList: true });
  $("ivs").addEventListener("click", () => (fresh = true));
  let grown = false;
  watch($("gwBox"), () => { if (grown || !$("gwBox").querySelector("svg") || $("v-dash").hidden) return; grown = true; go($("gwBox"), [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 -20px 0 0)" }], 1300); }, { childList: true });

  // ---------- Top movers: a row slides to its new place when the order changes ----------
  ["mvUp", "mvDn"].forEach((id) => {
    let was = new Map(); const box = $(id), read = () => [...box.querySelectorAll(".wr")];
    const heat = () => read().forEach((r) => { const m = /([+−-]?)([\d.]+)%/.exec(r.querySelector(".px").textContent); if (m) r.style.setProperty("--k", Math.min(1, m[2] / 4).toFixed(2)); });
    watch(box, (list) => {
      heat(); if (list && !list.some((m) => m.target === box)) return;
      const next = new Map(); read().forEach((r, i) => { const b = { x: r.offsetLeft, y: r.offsetTop }, o = was.get(r.dataset.s); next.set(r.dataset.s, b);
        if (o && (o.x !== b.x || o.y !== b.y)) go(r, [{ transform: `translate(${o.x - b.x}px,${o.y - b.y}px)` }, { transform: "none" }], 600);
        else if (!o) go(r, LOOK === "c" ? [{ transform: "perspective(600px) rotateX(-90deg)", transformOrigin: "50% 0" }, { transform: "none", transformOrigin: "50% 0" }] : [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], 380, { delay: i * 35, fill: "backwards" }); });
      if (next.size) was = next;
    }, { childList: true, subtree: true });
  });

  // ---------- Market clock: how much of the NSE day is over ----------
  const ses = make("span", "ses"); ses.innerHTML = `<span class="o" id="sesT"></span><b id="sesC"></b>`; $("feed").before(ses);
  const track = make("div", "strk", "<i></i>"); document.querySelector(".top").append(track);
  function clock() {
    const d = new Date(now() + 198e5), m = d.getUTCHours() * 60 + d.getUTCMinutes(), s = d.getUTCSeconds(), wk = d.getUTCDay() % 6 !== 0, on = wk && m >= 555 && m < 930, left = 930 - m - (s ? 1 : 0);
    const two = (n) => String(n).padStart(2, "0"), t = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(s)}`;
    $("sesC").textContent = t; $("sesT").textContent = on ? `NSE hours end in ${left >= 60 ? Math.floor(left / 60) + " h " : ""}${left % 60} min` : "Outside NSE hours";
    track.firstChild.style.transform = `scaleX(${on ? (m + s / 60 - 555) / 375 : wk && m >= 930 ? 1 : 0})`;
    document.querySelectorAll("[data-clock]").forEach((e) => LOOK === "c" && board(e, t.slice(0, 5) + " IST"));
  }

  // ---------- Words on flaps (option C) ----------
  const pad = (t, n) => t.toUpperCase().slice(0, n).padEnd(n, " ");
  function board(el, text) { // every flap runs through a few letters before it lands
    const n = +el.dataset.n || text.length, to = pad(text, n); if (el.dataset.w === to) return; el.dataset.w = to;
    while (el.children.length < n) el.append(make("span")); while (el.children.length > n) el.lastChild.remove();
    clearInterval(el.run); let k = 0; const abc = "ABCDEFGHIKLMNOPRSTUVY", old = [...el.children].map((c) => c.dataset.c || " ");
    const step = () => { let busy = false; [...el.children].forEach((c, i) => { const spins = to[i] === old[i] ? 0 : 2 + (i % 3) + Math.floor(i / 3); if (k < spins) { busy = true; flipCell(c, abc[(i * 7 + k * 5) % abc.length]); } else flipCell(c, to[i]); }); k++; if (!busy) clearInterval(el.run); };
    if (calm) { [...el.children].forEach((c, i) => flipCell(c, to[i])); return; }
    step(); el.run = setInterval(step, 95);
  }

  // ---------- The marker under the open page's name in the menu ----------
  const nav = $("nav"), ink = make("i", "ink"); nav.append(ink);
  function mark() { const b = nav.querySelector("[aria-current]"); ink.style.opacity = b ? 1 : 0; if (b) { ink.style.width = b.offsetWidth + "px"; ink.style.height = b.offsetHeight + "px"; ink.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`; } }
  addEventListener("resize", mark); document.fonts && document.fonts.ready.then(mark);

  // ---------- Going from one page to another ----------
  const VIEWS = ["term", "algo", "dash", "strat", "admin"], title = $("vTitle"); let at = "", entering = false;
  const curtain = make("div"); curtain.id = "curtain"; document.body.append(curtain);
  if (LOOK === "c") { const f = make("span", "flaps"); f.setAttribute("aria-hidden", "true"); f.dataset.n = 10; title.after(f); }
  function turn(v) {
    const from = VIEWS.indexOf(at), dir = VIEWS.indexOf(v) >= from ? 1 : -1, sec = $("v-" + v), first = !at; at = v; mark(); grown = false; if (v === "term") fresh = true;
    const parts = [...sec.querySelectorAll(":scope>*:not([hidden]),:scope>.term>.card,#gMain>*,.dash2>.card")].filter((e) => !e.matches(".term,.dash2,#gMain,dialog") && e.offsetParent);
    if (LOOK === "a") {
      go(title, [{ clipPath: "inset(0 0 100% 0)", transform: "translateY(60%)" }, { clipPath: "inset(-10% 0 -20% 0)", transform: "none" }], 620, { easing: "cubic-bezier(.2,.8,.2,1)" });
      if (!first && !entering) { curtain.style.display = "block"; const a = go(curtain, [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 100% 0)" }], 520); if (a) a.onfinish = () => (curtain.style.display = "none"); else curtain.style.display = "none"; }
      parts.forEach((p, i) => go(p, [{ transform: `translateY(${50 + i * 26}px)` }, { transform: "none" }], 640, { easing: "cubic-bezier(.2,.8,.2,1)" }));
    } else if (LOOK === "b") {
      parts.forEach((p, i) => go(p, [{ transform: `translateX(${dir * (wide() ? 90 : 100)}%)` }, { transform: "none" }], 420, { delay: Math.min(i, 5) * 45, fill: "backwards", easing: "cubic-bezier(.2,.8,.2,1)" }));
      go(title, [{ transform: `translateX(${dir * 40}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], 300);
    } else {
      board(document.querySelector(".top .flaps"), title.textContent);
      parts.forEach((p, i) => go(p, [{ transform: "perspective(1400px) rotateX(-88deg)", transformOrigin: "50% 0" }, { transform: "perspective(1400px) rotateX(9deg)", transformOrigin: "50% 0", offset: 0.75 }, { transform: "none", transformOrigin: "50% 0" }], 440, { delay: Math.min(i, 6) * 60, fill: "backwards", easing: "ease-out" }));
    }
  }
  const seen = new MutationObserver(() => { const v = VIEWS.find((k) => !$("v-" + k).hidden); if (!$("app").hidden && v !== at) turn(v); });
  [...nav.querySelectorAll("button"), $("navAdmin")].forEach((b) => seen.observe(b, { attributes: true, attributeFilter: ["aria-current"] }));

  // ---------- Ticker tape (option B) ----------
  if (LOOK === "b") {
    const tape = make("div", "tape", "<div></div>"), run = tape.firstChild; tape.setAttribute("aria-hidden", "true"); $("app").prepend(tape); let names = "", anim;
    setInterval(() => {
      if ($("app").hidden || document.hidden) return;
      const items = new Map(); document.querySelectorAll("#wl .wr,#mv .wr").forEach((r) => { const p = r.querySelector(".px"), g = r.querySelector(".cg"); if (!p.textContent) return; const small = p.querySelector("small"), pct = /[+−-]?[\d.]+%/.exec(small ? small.textContent : g ? g.textContent.replace(/.*\(/, "") : ""); items.set(r.dataset.s.split(":")[1], [small ? p.firstChild.textContent : p.textContent, pct ? pct[0].replace(/^(?=\d)/, /up/.test(p.className) ? "+" : "") : "", (p.className.match(/up|down/) || [""])[0]]); });
      const key = [...items.keys()].slice(0, 28), k = key.join(); if (!key.length) return;
      if (k !== names) { const same = names && key.length === names.split(",").length; names = k; run.innerHTML = [0, 1].map(() => key.map((n) => `<span><b>${n}</b><em></em><i></i></span>`).join("")).join("");
        const t = anim && same ? anim.currentTime : 0; if (anim) anim.cancel(); anim = calm ? null : run.animate([{ transform: "none" }, { transform: "translateX(-50%)" }], { duration: key.length * 3600, iterations: Infinity }); if (anim) anim.currentTime = t; }
      [...run.children].forEach((s, i) => { const [p, g, c] = items.get(key[i % key.length]); s.className = c; s.children[1].textContent = p; s.children[2].textContent = g; });
    }, 1000);
  }

  // ---------- Login: a live market behind the login box, and the way into the desk ----------
  const stage = make("div"); stage.id = "stage"; stage.setAttribute("aria-hidden", "true"); document.body.append(stage);
  let raf = 0, paint = null;
  function market(cv, col) { // candles that keep forming. Decoration only: no real or sample prices
    const g = cv.getContext("2d"), bars = []; let v = 0.5, W, H, w, off = 0, last = 0;
    const next = () => { const o = v; v += (Math.random() - 0.5) * 0.13 + (0.5 - v) * 0.06; return { o, c: v, h: Math.max(o, v) + Math.random() * 0.045, l: Math.min(o, v) - Math.random() * 0.045 }; };
    const size = () => { const r = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0); w = W < 700 ? 15 : 26; while (bars.length < W / w + 3) bars.push(next()); };
    size(); addEventListener("resize", size);
    return (t) => { if (t - last < 30) return; const dt = last ? Math.min(60, t - last) : 0; last = t; off += dt * 0.03; if (off >= w) { off -= w; bars.shift(); bars.push(next()); }
      g.fillStyle = col.bg; g.fillRect(0, 0, W, H); const Y = (x) => H * (1.02 - x * 1.04); bars.forEach((b, i) => { const x = i * w - off, up = b.c >= b.o; g.fillStyle = up ? col.up : col.down; g.fillRect(x + w * 0.46, Y(b.h), Math.max(1.5, w * 0.08), Y(b.l) - Y(b.h)); g.fillRect(x + w * 0.16, Y(Math.max(b.o, b.c)), w * 0.68, Math.max(2, Math.abs(Y(b.o) - Y(b.c)))); }); };
  }
  const loop = (t) => { if (paint) paint(t); raf = calm ? 0 : requestAnimationFrame(loop); };
  let origin = "50% 30%";
  function letters(way) { // A: TRUST ALPHA is cut out of a white sheet, and the market moves behind it. On a phone the sheet comes after login
    const W = innerWidth, H = innerHeight, small = W < 900, fs = small ? W * 0.285 : Math.min(W * 0.155, H * 0.36), x = small ? W / 2 : W * 0.045, an = small ? "middle" : "start", sheet = stage.querySelector("svg"); if (!sheet) return;
    const y1 = H / 2 - fs * 0.06, y2 = H / 2 + fs * 0.86;
    if (small && way !== true) { sheet.innerHTML = ""; return; }
    sheet.innerHTML = `<defs><mask id="cut"><rect width="100%" height="100%" fill="#fff"/><g font-family="DM Serif Display,Georgia,serif" font-size="${fs}" text-anchor="${an}" fill="#000"><text x="${x}" y="${y1}">TRUST</text><text x="${x}" y="${y2}">ALPHA</text></g></mask></defs><rect width="100%" height="100%" fill="#fff" mask="url(#cut)"/>`;
    const t = stage.querySelector("text"); if (t && t.getExtentOfChar) try { const e = t.getExtentOfChar(0); origin = `${e.x + e.width / 2}px ${y1 - fs * 0.3}px`; } catch {}
  }
  function login() {
    cancelAnimationFrame(raf); at = ""; curtain.style.display = "none"; stage.style.display = "block"; stage.style.zIndex = 0;
    if (LOOK === "c") { stage.innerHTML = `<div class="bb"><div class="flaps" data-n="11"></div><div class="flaps" data-n="11"></div><div class="flaps" data-n="11" data-clock></div></div>`; const f = stage.querySelectorAll(".flaps"); board(f[0], "Trust Alpha"); board(f[1], "Trading"); clock(); return; }
    stage.innerHTML = "<canvas></canvas>" + (LOOK === "a" ? "<svg></svg>" : "");
    paint = market(stage.firstChild, LOOK === "a" ? { bg: "#111", up: "#d4a843", down: "#f3ead3" } : { bg: "#1f2326", up: "#2f6a55", down: "#6d4741" });
    if (LOOK === "a") { letters(); document.fonts.ready.then(() => letters()); }
    loop(0); if (calm) paint(1000);
  }
  function enter() {
    entering = true; setTimeout(() => (entering = false), 1200); const done = () => { cancelAnimationFrame(raf); paint = null; stage.style.display = "none"; stage.innerHTML = ""; };
    if (calm) return done(); stage.style.zIndex = 90;
    if (LOOK === "a") { letters(true); const s = stage.querySelector("svg"), hold = innerWidth < 900 ? 280 : 0; s.style.transformOrigin = origin; go(s, [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(9)", opacity: 1, offset: 0.72 }, { transform: "scale(30)", opacity: 0 }], 1000, { delay: hold, easing: "cubic-bezier(.6,0,.6,1)", fill: "both" }); go(stage, [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 100% 0)" }], 620, { delay: 950 + hold, fill: "both" }).onfinish = done; }
    else if (LOOK === "b") go(stage, [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 0 100%)" }], 750, { fill: "forwards" }).onfinish = done;
    else { const f = stage.querySelectorAll(".flaps"); board(f[1], "Welcome"); go(stage, [{ transform: "none" }, { transform: "translateY(-100%)" }], 600, { delay: 750, fill: "both" }).onfinish = done; }
  }
  addEventListener("resize", () => LOOK === "a" && !$("login").hidden && letters());
  watch($("login"), () => { if ($("login").hidden) { if (stage.innerHTML) enter(); } else if (!stage.innerHTML) login(); }, { attributes: true, attributeFilter: ["hidden"] });

  // ---------- Option A: the title drifts as you scroll, and the black P&L card is covered by the next one ----------
  if (LOOK === "a" && !calm) addEventListener("scroll", () => {
    const y = scrollY; if (y < 500) { title.style.transform = `translateY(${Math.min(60, y * 0.3)}px)`; title.style.opacity = String(Math.max(0, 1 - y / 170)); }
    if (wide() && at === "dash") { const pf = document.querySelector(".pf"), nx = pf.nextElementSibling, k = Math.max(0, Math.min(1, 1 - (nx.offsetTop - pf.offsetTop) / pf.offsetHeight)); pf.style.scale = String(1 - k * 0.05); }
  }, { passive: true });

  clock(); setInterval(clock, 1000);
})();
