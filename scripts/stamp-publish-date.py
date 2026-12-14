"""Write the publish time into the homepage's "Last updated" line.

Netlify runs this on every deploy (see netlify.toml), so the line always follows the
last publish, whether that came from Claude or from a Pages CMS edit.
It fills each <p ... data-published hidden>Last updated <time></time></p>: the time gets
the publish moment (datetime, in UTC) and the date as text, and the line is shown.
assets/last-updated.js then turns the date into "today", "yesterday", "2 days ago" and so on.
Until a deploy has run, the line stays hidden, so a page that was never stamped shows nothing.

It only changes Netlify's copy during the deploy. To preview locally, run it on a copy of
the site: python3 scripts/stamp-publish-date.py <site folder>
If no page has the line, it stops with an error, so the deploy fails.
"""
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
now = datetime.now(timezone.utc)
stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
words = f"{now.day} {now:%B %Y}"   # 14 December 2026

line = re.compile(r'(<p\b[^>]*\bdata-published\b[^>]*?)\s+hidden(\s*[^>]*>.*?)<time></time>', re.S)
stamped = 0
for page in [root / "index.html"]:
    text = page.read_text(encoding="utf-8")
    new, n = line.subn(lambda m: f'{m.group(1)}{m.group(2)}<time datetime="{stamp}">{words}</time>', text)
    if n:
        page.write_text(new, encoding="utf-8")
        stamped += n
if not stamped:
    sys.exit("stamp-publish-date: no Last updated line found on the homepage")
print(f"stamp-publish-date: {stamp}")
