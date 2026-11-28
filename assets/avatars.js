/* Homepage: clicking any avatar, the first one or a copy, adds one more in a random spot. */
(() => {
  const main = document.getElementById("avatars");
  const status = document.getElementById("avatar-count");
  const original = main.querySelector(".avatar-btn");
  let count = 1;
  let announce;

  main.addEventListener("click", (event) => {
    if (!event.target.closest(".avatar-btn")) return;

    const copy = original.cloneNode(true);
    // 0 to 1 across and down the screen; the CSS keeps the whole avatar in view.
    copy.style.setProperty("--x", Math.random());
    copy.style.setProperty("--y", Math.random());
    copy.classList.add("is-copy");
    main.append(copy);
    count += 1;

    // Tell screen readers once the clicking pauses, not on every click.
    clearTimeout(announce);
    announce = setTimeout(() => { status.textContent = `${count} avatars`; }, 500);
  });
})();
