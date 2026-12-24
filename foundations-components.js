/* Foundations components: corner smoothing, the tab bar's slide and the slider.
   Gives .button, .tag, .tooltip, .slider-bar, .input-field, .textarea-field, .select-field and the tab bar Figma's 100% corner smoothing: the
   button's and slider's fill and focus ring, the tag's fill, the tooltip's fill and edge, the input's, textarea's and select's fill, edge and focus ring, the pill track, the selected
   tab's fill and edge, and every tab's focus ring.
   Load after foundations-components.css: <script src="foundations-components.js" defer></script>
   Without it, they keep plain rounded corners.
   It also gives each .tab-bar one shared indicator (the Pill chip or the Underline line) that
   slides to the newly selected tab; without it the selected tab draws its own and nothing moves.
   It draws each .slider's fill, keeps its value text in step and handles touch drags; without
   it the browser's own slider shows.
   It grows each textarea with its text in browsers without CSS field-sizing.
   The maths is Figma's squircle (as in the figma-squircle library, MIT), the same as the
   website's assets/squircle.js. */
(() => {
  const SELECTOR = ".button, .tag, .tooltip, .tab-bar-pill, .tab-item, .slider-bar, .input-field, .textarea-field, .select-field";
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

  // Tab bar indicator: one per bar, placed on the tab with aria-selected="true". When the
  // selection changes it slides and resizes there in 200ms, ease-out, redrawing its smoothed
  // outline every frame. It jumps instead when the bar first appears or has no placement yet,
  // and for reduced motion.
  const SLIDE_MS = 200;   // raw ok: Foundations has no motion tokens
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);   // the CSS cubic-bezier(0.33, 1, 0.68, 1)
  const stillMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const bars = new WeakMap();

  function indicatorFor(bar) {
    let st = bars.get(bar);
    if (!st || !st.el.isConnected || st.el.parentNode !== bar) {
      const el = document.createElement("span");
      el.className = "tab-indicator";
      el.setAttribute("aria-hidden", "true");
      bar.appendChild(el);
      st = { el, x: 0, w: 0, placed: false, tab: null, frame: 0 };
      bars.set(bar, st);
      bar.setAttribute("data-tab-indicator", "");
    }
    return st;
  }

  function drawIndicator(st, x, w) {
    st.x = x;
    st.w = w;
    st.el.style.transform = `translateX(${n(x)}px)`;
    st.el.style.inlineSize = `${n(w)}px`;
    if (!st.pill) return;
    const { h, r, t } = st;
    st.el.style.setProperty("--smooth-shape", `path('${shape(w, h, r)}')`);
    st.el.style.setProperty("--smooth-inner", `path('${shape(w - 2 * t, h - 2 * t, Math.max(r - t, 0), t, t)}')`);
  }

  function placeIndicator(bar, slide) {
    const st = indicatorFor(bar);
    const tab = bar.querySelector(':scope > .tab-item[aria-selected="true"]');
    // The page set the same selection again: leave any slide running.
    if (slide && st.placed && st.tab === tab) return;
    cancelAnimationFrame(st.frame);
    if (!tab || !bar.offsetWidth || !tab.offsetWidth) {
      st.el.style.visibility = "hidden";
      st.placed = false;
      st.tab = null;
      return;
    }
    // Measured from the layout boxes, undoing any scale on the bar (a dialog opening).
    const barBox = bar.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    const scale = barBox.width / parseFloat(getComputedStyle(bar).width) || 1;
    const x = (tabBox.left - barBox.left) / scale;
    const w = tabBox.width / scale;
    st.pill = bar.classList.contains("tab-bar-pill");
    if (st.pill) {
      st.h = tabBox.height / scale;
      st.r = parseFloat(getComputedStyle(tab).borderTopLeftRadius) || 0;
      st.t = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--stroke-sm")) || 0;
      st.el.style.insetBlockStart = `${n((tabBox.top - barBox.top) / scale)}px`;
      st.el.style.blockSize = `${n(st.h)}px`;
    }
    st.el.style.visibility = "";
    const moving = slide && st.placed && st.tab !== tab && !stillMotion.matches &&
      (Math.abs(st.x - x) > 0.5 || Math.abs(st.w - w) > 0.5);
    // Once the first selection is drawn, later ones fade the tab text (data-tab-ready).
    if (!st.placed) requestAnimationFrame(() => st.placed && bar.setAttribute("data-tab-ready", ""));
    st.placed = true;
    st.tab = tab;
    if (!moving) {
      drawIndicator(st, x, w);
      return;
    }
    const fromX = st.x;
    const fromW = st.w;
    const begin = performance.now();
    const step = (now) => {
      const p = Math.min((now - begin) / SLIDE_MS, 1);
      const e = easeOut(p);
      drawIndicator(st, fromX + (x - fromX) * e, fromW + (w - fromW) * e);
      if (p < 1) st.frame = requestAnimationFrame(step);
    };
    drawIndicator(st, fromX, fromW);
    st.frame = requestAnimationFrame(step);
  }

  // Slider: the fill runs from the start of the range, or from zero when the range has a minus
  // side, to the value. The value text follows, with its data-unit.
  function drawSlider(input) {
    const bar = input.parentNode;
    const min = parseFloat(input.min || 0);
    const max = parseFloat(input.max || 100);
    const at = (v) => (max > min ? ((v - min) / (max - min)) * 100 : 0);
    const value = at(input.valueAsNumber);
    const zero = at(Math.min(Math.max(0, min), max));
    bar.style.setProperty("--slider-from", `${n(Math.min(value, zero))}%`);
    bar.style.setProperty("--slider-to", `${n(Math.max(value, zero))}%`);
    const text = bar.closest(".slider")?.querySelector(".slider-value");
    if (text) {
      const unit = text.dataset.unit || "";
      text.textContent = input.value + unit;
      if (unit) input.setAttribute("aria-valuetext", input.value + unit);
    }
    bar.setAttribute("data-slider-ready", "");
  }

  // Touch: nothing moves until the finger goes sideways, so a tap or an up-down swipe scrolls
  // the page without changing a value. Then the value follows the finger from where it was.
  const SLOP = 4;   // raw ok: how far a finger wobbles, not a design value
  const coarse = matchMedia("(pointer: coarse)");
  function addSlider(input) {
    drawSlider(input);
    input.addEventListener("input", () => drawSlider(input));
    input.addEventListener("change", () => drawSlider(input));
    const field = input.closest(".slider");
    if (!field) return;
    let drag = null;
    const send = (type) => input.dispatchEvent(new Event(type, { bubbles: true }));
    field.addEventListener("pointerdown", (e) => {
      if (!coarse.matches || !e.isPrimary || e.button || input.disabled) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: input.valueAsNumber, start: input.value, on: false };
    });
    field.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.on) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        if (Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }
        drag.on = true;
        field.setPointerCapture(e.pointerId);
      }
      const range = parseFloat(input.max || 100) - parseFloat(input.min || 0);
      const way = getComputedStyle(field).direction === "rtl" ? -1 : 1;
      const before = input.value;
      // The browser keeps it inside min and max, and on a step.
      input.value = drag.from + ((way * dx) / input.parentNode.getBoundingClientRect().width) * range;
      if (input.value !== before) send("input");
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const changed = drag.on && input.value !== drag.start;
      drag = null;
      if (changed) send("change");
    };
    field.addEventListener("pointerup", end);
    field.addEventListener("pointercancel", end);
  }

  // Textarea: browsers without field-sizing get their height from the text here.
  const TEXTAREA = ".textarea-field > textarea";
  const growsItself = CSS.supports("field-sizing", "content");
  function grow(textarea) {
    if (growsItself) return;
    textarea.style.blockSize = "auto";
    textarea.style.blockSize = `${textarea.scrollHeight}px`;
  }

  function start() {
    const seen = new WeakSet();
    const resize = new ResizeObserver((entries) => entries.forEach((e) => {
      // A new width can wrap the text differently.
      e.target.querySelectorAll(":scope > textarea").forEach(grow);
      smooth(e.target);
    }));
    // A bar or tab changing size (fonts loading, the 820px step, a dialog opening) re-places
    // the indicator without sliding.
    const barResize = new ResizeObserver((entries) => {
      const touched = new Set();
      entries.forEach((e) => {
        const bar = e.target.closest(".tab-bar");
        if (bar) touched.add(bar);
      });
      touched.forEach((bar) => placeIndicator(bar, false));
    });
    const seenBars = new WeakSet();
    const addBars = (node) => {
      const found = node.matches(".tab-bar") ? [node] : [...node.querySelectorAll(".tab-bar")];
      for (const bar of found) {
        if (seenBars.has(bar)) continue;
        seenBars.add(bar);
        barResize.observe(bar);
        bar.querySelectorAll(":scope > .tab-item").forEach((tab) => barResize.observe(tab));
        placeIndicator(bar, false);
      }
    };
    const SLIDER = '.slider-bar > input[type="range"]';
    const seenSliders = new WeakSet();
    const add = (node) => {
      if (!node.querySelectorAll) return;
      addBars(node);
      for (const input of [node, ...node.querySelectorAll(SLIDER)]) {
        if (!input.matches(SLIDER) || seenSliders.has(input)) continue;
        seenSliders.add(input);
        addSlider(input);
      }
      const found = node.matches(SELECTOR) ? [node] : [];
      found.push(...node.querySelectorAll(SELECTOR));
      for (const el of found) {
        if (seen.has(el)) continue;
        seen.add(el);
        resize.observe(el);
      }
    };
    add(document.body);
    new MutationObserver((list) => {
      const changed = new Set();
      list.forEach((m) => {
        if (m.type === "childList") m.addedNodes.forEach(add);
        else if (m.target.matches?.(".tab-bar > .tab-item")) changed.add(m.target.parentNode);
      });
      // A new selection slides the indicator.
      changed.forEach((bar) => placeIndicator(bar, true));
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    document.addEventListener("input", (e) => {
      if (e.target.matches?.(TEXTAREA)) grow(e.target);
    });
    // A form put back to its starting values.
    document.addEventListener("reset", (e) => setTimeout(() => {
      e.target.querySelectorAll(SLIDER).forEach(drawSlider);
      e.target.querySelectorAll(TEXTAREA).forEach(grow);
    }));
    // The 820px step changes the radius without always changing the size.
    const redraw = () => {
      document.querySelectorAll(SELECTOR).forEach(smooth);
      document.querySelectorAll(".tab-bar").forEach((bar) => placeIndicator(bar, false));
    };
    matchMedia("(max-width: 820px)").addEventListener("change", redraw);
    document.fonts?.ready.then(redraw);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
