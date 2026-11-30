/* Clicking the avatar on a project page leads home, where the pointer is already
   resting on the avatar. That isn't a new hover, so the spin and sound wait until
   the pointer has left it. Load in the head, without defer, before cuelume binds. */
(() => {
  const KEY = "avatar-clicked";
  const onAvatar = (el) => el instanceof Element && el.closest(".avatar-btn");

  addEventListener("click", (event) => {
    const avatar = onAvatar(event.target);
    const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    /* detail is 0 when the click came from the keyboard */
    if (!avatar || !avatar.href || !plain || event.detail === 0) return;
    try { sessionStorage.setItem(KEY, "1"); } catch {}
  }, true);

  let arrived = false;
  try {
    arrived = sessionStorage.getItem(KEY) !== null;
    sessionStorage.removeItem(KEY);
  } catch {}
  if (!arrived) return;

  const root = document.documentElement;
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  const settle = () => {
    root.classList.remove("avatar-resting");
    listening.abort();
  };

  root.classList.add("avatar-resting");

  addEventListener("pointerenter", (event) => {
    if (onAvatar(event.target)) event.stopImmediatePropagation();
  }, options);

  addEventListener("pointerout", (event) => {
    if (onAvatar(event.target) && !onAvatar(event.relatedTarget)) settle();
  }, options);

  /* The pointer may already be elsewhere by the time the page is ready. */
  addEventListener("pointermove", (event) => {
    if (!document.querySelector(".avatar-btn")) return;
    if (!onAvatar(document.elementFromPoint(event.clientX, event.clientY))) settle();
  }, options);
})();
