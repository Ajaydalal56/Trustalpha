// Shared motion for the homepage previews: word-by-word headings, scroll reveals,
// staggered grids, counters, parallax, scroll progress and a shadow on the header.
{
  const root = document.documentElement;
  root.classList.add("js");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // split headings into words
  document.querySelectorAll("[data-split]").forEach((h) => {
    const walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    let i = 0;
    nodes.forEach((n) => {
      const parts = n.textContent.split(/(\s+)/), frag = document.createDocumentFragment();
      parts.forEach((p) => {
        if (!p) return;
        if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
        const w = document.createElement("span"), s = document.createElement("span");
        w.className = "w"; s.textContent = p; s.style.transitionDelay = (i++ * 70) + "ms";
        w.appendChild(s); frag.appendChild(w);
      });
      n.parentNode.replaceChild(frag, n);
    });
  });

  // stagger: children of [data-stagger] reveal one after another
  document.querySelectorAll("[data-stagger]").forEach((g) => {
    [...g.children].forEach((c, i) => { c.classList.add("rv"); c.style.transitionDelay = (i % 8) * 90 + "ms"; });
  });
  document.querySelectorAll(".reveal").forEach((e) => e.classList.add("rv"));

  // counters
  const count = (el) => {
    const end = +el.dataset.count, dur = calm ? 400 : 1600, t0 = performance.now();
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(end * e).toLocaleString("en-IN"); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };

  // a fully clipped element never counts as visible, so clip reveals watch their parent
  const proxy = new WeakMap();
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const t = proxy.get(e.target) || e.target;
    t.classList.add("in", "split-in");
    if (t.dataset.count) count(t);
    io.unobserve(e.target);
  }), { threshold: 0.14, rootMargin: "0px 0px -6% 0px" });
  const watch = () => document.querySelectorAll(".rv:not(.in),[data-split]:not(.split-in),[data-count]").forEach((e) => {
    if (e.classList.contains("clip") && e.parentElement) { proxy.set(e.parentElement, e); io.observe(e.parentElement); } else io.observe(e);
  });
  watch();
  // the first screen animates in right away
  requestAnimationFrame(() => setTimeout(() => document.querySelectorAll("[data-split]").forEach((h) => { if (h.getBoundingClientRect().top < innerHeight) h.classList.add("split-in"); }), 120));
  window.taMotionWatch = watch; // for content a page adds later

  // parallax, scroll progress, header shadow
  const sp = document.createElement("div"); sp.id = "sp"; document.body.appendChild(sp);
  const hd = document.querySelector("header"), px = [...document.querySelectorAll("[data-px]")];
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    const y = scrollY, h = document.documentElement.scrollHeight - innerHeight;
    sp.style.transform = `scaleX(${h > 0 ? y / h : 0})`;
    if (hd) hd.classList.toggle("scrolled", y > 8);
    if (!calm) px.forEach((el) => {
      const r = el.parentElement.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      el.style.transform = `translate3d(0,${((r.top + r.height / 2 - innerHeight / 2) * -(+el.dataset.px || 0.15)).toFixed(1)}px,0) scale(1.15)`;
    });
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();
}
