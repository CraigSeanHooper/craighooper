/* Homepage "Last updated" line (Figma: last-updated-wrapper).
   Each deploy writes the publish time into it (scripts/stamp-publish-date.py); this turns it into
   words counted in the visitor's own calendar days: "today", "yesterday", "2 days ago",
   then months and years. Without this script the line shows the date itself. */
(() => {
  const time = document.querySelector("[data-published] time[datetime]");
  if (!time) return;
  const then = new Date(time.dateTime);
  if (isNaN(then)) return;
  const day = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
  const days = Math.max(0, Math.round(day(new Date()) - day(then)));
  const say = new Intl.RelativeTimeFormat("en-CA", { numeric: "auto" });
  time.textContent =
    days < 31  ? say.format(-days, "day") :
    days < 365 ? say.format(-Math.floor(days / 30.44), "month") :
                 say.format(-Math.floor(days / 365.25), "year");
  time.title = then.toLocaleDateString("en-CA", { day: "numeric", month: "long", year: "numeric" });
})();
