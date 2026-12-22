/* Homepage photo stack (Figma: photos 3773:131).
   Click, tap or press Enter/Space on the front photo: it flies out and tucks in at the back,
   and the others move forward one place. With reduced motion the photos just swap places. */
(() => {
  const stack = document.querySelector("[data-stack]");
  if (!stack) return;
  const button = stack.querySelector(".stack-next");
  // order[0] is the front photo
  let order = [...stack.querySelectorAll(".card")].sort((a, b) => a.dataset.slot - b.dataset.slot);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let running = null;

  function place() { order.forEach((card, i) => { card.dataset.slot = i; }); }

  function next() {
    if (running) running.finish();
    const front = order[0];
    order = [...order.slice(1), front];
    if (still.matches) { place(); return; }

    // where the front photo is now, and where it ends up
    const from = getComputedStyle(front);
    const x = from.getPropertyValue("--x").trim(), y = from.getPropertyValue("--y").trim();
    const start = { translate: `${x} ${y}`, rotate: from.rotate };
    front.classList.add("moving");
    place();
    const to = getComputedStyle(front);
    const end = { translate: to.translate, rotate: to.rotate };

    const size = front.offsetWidth;
    const out = { translate: `calc(${x} + ${0.6 * size}px) calc(${y} - ${0.04 * size}px)`, rotate: "6deg" };
    // timing per stretch (not for the whole run), so the drop behind happens exactly at the far point
    // quick away, then a long soft landing
    const outEase = "cubic-bezier(0.2, 0.7, 0.3, 1)", backEase = "cubic-bezier(0.3, 0.2, 0, 1)";
    running = front.animate([
      { ...start, zIndex: 4, easing: outEase },   // stays above the new front photo on the way out
      { ...out, zIndex: 4, offset: 0.3 },
      { ...out, zIndex: 0, offset: 0.31, easing: backEase },  // then drops behind the others
      { ...end, zIndex: 0 },
    ], { duration: 640 });
    running.onfinish = running.oncancel = () => { front.classList.remove("moving"); running = null; };
  }

  // a click or tap, or Enter/Space
  button.addEventListener("click", next);
})();
