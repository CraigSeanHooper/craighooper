/* Foundations components: corner smoothing.
   Gives .button, .tag, .tooltip and the tab bar Figma's 100% corner smoothing: the button's fill
   and focus ring, the tag's fill, the tooltip's fill and edge, the pill track, the selected
   tab's fill and edge, and every tab's focus ring.
   Load after foundations-components.css: <script src="foundations-components.js" defer></script>
   Without it, they keep plain rounded corners.
   The maths is Figma's squircle (as in the figma-squircle library, MIT), the same as the
   website's assets/squircle.js. */
(() => {
  const SELECTOR = ".button, .tag, .tooltip, .tab-bar-pill, .tab-item";
  const rad = (deg) => (deg * Math.PI) / 180;
  const n = (v) => v.toFixed(4);

  // One corner's curve, for a radius r inside a budget (half the shorter side), smoothing 1.
  function corner(r, budget) {
    const smoothing = 1;
    let p = (1 + smoothing) * r;
    const arcMeasure = 90 * (1 - smoothing);
    const arc = Math.sin(rad(arcMeasure / 2)) * r * Math.SQRT2;
    const alpha = (90 - arcMeasure) / 2;
    const p3ToP4 = r * Math.tan(rad(alpha / 2));
    const beta = 45 * smoothing;
    const c = p3ToP4 * Math.cos(rad(beta));
    const d = c * Math.tan(rad(beta));
    let b = (p - arc - c - d) / 3;
    let a = 2 * b;
    if (p > budget) {
      const left = budget - d - arc - c;
      b = Math.min(b, left - left / 6);
      a = left - b;
      p = budget;
    }
    return { a, b, c, d, p, arc, r };
  }

  // The outline of a w × h box with radius r, smoothed, as an SVG path starting at (x, y).
  function shape(w, h, r, x = 0, y = 0) {
    const k = corner(Math.min(r, Math.min(w, h) / 2), Math.min(w, h) / 2);
    const { a, b, c, d, p, arc } = k;
    const R = k.r;
    if (!R) return `M ${n(x)} ${n(y)} h ${n(w)} v ${n(h)} h ${n(-w)} Z`;
    return [
      `M ${n(x + w - p)} ${n(y)}`,
      `c ${n(a)} 0 ${n(a + b)} 0 ${n(a + b + c)} ${n(d)}`,
      `a ${n(R)} ${n(R)} 0 0 1 ${n(arc)} ${n(arc)}`,
      `c ${n(d)} ${n(c)} ${n(d)} ${n(b + c)} ${n(d)} ${n(a + b + c)}`,
      `L ${n(x + w)} ${n(y + h - p)}`,
      `c 0 ${n(a)} 0 ${n(a + b)} ${n(-d)} ${n(a + b + c)}`,
      `a ${n(R)} ${n(R)} 0 0 1 ${n(-arc)} ${n(arc)}`,
      `c ${n(-c)} ${n(d)} ${n(-(b + c))} ${n(d)} ${n(-(a + b + c))} ${n(d)}`,
      `L ${n(x + p)} ${n(y + h)}`,
      `c ${n(-a)} 0 ${n(-(a + b))} 0 ${n(-(a + b + c))} ${n(-d)}`,
      `a ${n(R)} ${n(R)} 0 0 1 ${n(-arc)} ${n(-arc)}`,
      `c ${n(-d)} ${n(-c)} ${n(-d)} ${n(-(b + c))} ${n(-d)} ${n(-(a + b + c))}`,
      `L ${n(x)} ${n(y + p)}`,
      `c 0 ${n(-a)} 0 ${n(-(a + b))} ${n(d)} ${n(-(a + b + c))}`,
      `a ${n(R)} ${n(R)} 0 0 1 ${n(arc)} ${n(-arc)}`,
      `c ${n(c)} ${n(-d)} ${n(b + c)} ${n(-d)} ${n(a + b + c)} ${n(-d)}`,
      "Z",
    ].join(" ");
  }

  // Hands the element its smoothed outline (--smooth-shape), the same shape inset by
  // --stroke-sm (--smooth-inner, a tooltip's fill inside its edge) and a focus ring
  // (--smooth-ring), --stroke-md wide and --stroke-md outside the element, as in Figma, and a
  // --stroke-sm edge just inside the outline (--smooth-edge, Tertiary button's stroke).
  function smooth(el) {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h) return;
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--stroke-md")) || 0;
    const t = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--stroke-sm")) || 0;
    const gap = s;
    const outer = shape(w + 2 * (gap + s), h + 2 * (gap + s), r + gap + s);
    const inner = shape(w + 2 * gap, h + 2 * gap, r + gap, s, s);
    el.style.setProperty("--smooth-shape", `path('${shape(w, h, r)}')`);
    el.style.setProperty("--smooth-inner", `path('${shape(w - 2 * t, h - 2 * t, Math.max(r - t, 0), t, t)}')`);
    el.style.setProperty("--smooth-ring", `path(evenodd, '${outer} ${inner}')`);
    el.style.setProperty("--smooth-edge", `path(evenodd, '${shape(w, h, r)} ${shape(w - 2 * t, h - 2 * t, Math.max(r - t, 0), t, t)}')`);
    el.setAttribute("data-smooth-ready", "");
  }

  function start() {
    const seen = new WeakSet();
    const resize = new ResizeObserver((entries) => entries.forEach((e) => smooth(e.target)));
    const add = (node) => {
      if (!node.querySelectorAll) return;
      const found = node.matches(SELECTOR) ? [node] : [];
      found.push(...node.querySelectorAll(SELECTOR));
      for (const el of found) {
        if (seen.has(el)) continue;
        seen.add(el);
        resize.observe(el);
      }
    };
    add(document.body);
    new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(add)))
      .observe(document.body, { childList: true, subtree: true });
    // The 820px step changes the radius without always changing the size.
    matchMedia("(max-width: 820px)").addEventListener("change", () =>
      document.querySelectorAll(SELECTOR).forEach(smooth));
    document.fonts?.ready.then(() => document.querySelectorAll(SELECTOR).forEach(smooth));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
