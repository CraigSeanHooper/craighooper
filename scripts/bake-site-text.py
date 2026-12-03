"""Write the Pages CMS text into the website's pages.

Netlify runs this on every deploy (see netlify.toml), so each page arrives with
Craig's current text already in place, instead of swapping it in after the page loads.

Text comes from content/home.json (headline, the line under it, email, social links)
and content/projects/<page>.json (each project's homepage link and description).
Pages mark where text goes:
  data-cms="key"           the element's text
  data-cms-href="key"      the element's link ("mailto" = the email address)
  data-cms-content="key"   a meta tag's content
Keys are paths into the text, e.g. projects.site-watcher.description. A few are made
from others: title, summary, mailto, projects.<page>.summary.

In the text, a line break (Enter) becomes a break shown on desktop only. In
descriptions the last two words are kept together so the last line is never one word.

It only changes Netlify's copy during the deploy. To preview locally, run it on a
copy of the site: python3 scripts/bake-site-text.py <site folder>
If a page asks for text that's missing or empty, it stops with an error, so the
deploy fails and the last good version stays live.
"""
import html
import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
data = json.loads((root / "content/home.json").read_text(encoding="utf-8"))
data["projects"] = {
    p.stem: json.loads(p.read_text(encoding="utf-8"))
    for p in sorted((root / "content/projects").glob("*.json"))
}


def lines(s):
    return [l.strip() for l in re.split(r"\r?\n", s) if l.strip()]


def plain(s):
    return " ".join(lines(s))


def sentence(s):
    s = plain(s)
    return s if s.endswith((".", "!", "?")) else s + "."


data["title"] = "Craig Hooper. " + sentence(data.get("headline", ""))
data["summary"] = sentence(data.get("intro", ""))
data["mailto"] = "mailto:" + plain(data.get("email", ""))
for project in data["projects"].values():
    project["summary"] = plain(project.get("description", ""))


def lookup(key, page):
    value = data
    for part in key.split("."):
        value = value.get(part) if isinstance(value, dict) else None
    if not isinstance(value, str) or not value.strip():
        sys.exit(f"bake-site-text: {page} needs '{key}', but it's missing or empty")
    return value


def to_html(key, value):
    parts = [html.escape(l, quote=False) for l in lines(value)]
    if key.endswith(".description"):
        last = parts[-1].rsplit(" ", 1)
        if len(last) == 2:
            parts[-1] = last[0] + "&nbsp;" + last[1]
    return '<br class="wide-break"> '.join(parts)


pages = [p for p in sorted(root.rglob("*.html")) if ".git" not in p.parts]
for path in pages:
    page = path.read_text(encoding="utf-8")
    if "data-cms" not in page:
        continue
    name = str(path.relative_to(root))

    def fill_text(m):
        return m.group(1) + to_html(m.group(3), lookup(m.group(3), name)) + m.group(4)

    page = re.sub(r'(<(\w+)\b[^>]*\sdata-cms="([^"]+)"[^>]*>)(?:.*?)(</\2>)', fill_text, page, flags=re.S)

    for attr in ("href", "content"):
        def fill_attr(m, attr=attr):
            tag = m.group(0)
            value = html.escape(plain(lookup(m.group(1), name)))
            tag, n = re.subn(r'\s' + attr + r'="[^"]*"', lambda _: f' {attr}="{value}"', tag, count=1)
            if n != 1:
                sys.exit(f"bake-site-text: {name} has data-cms-{attr} on a tag without {attr}")
            return tag
        page = re.sub(r'<[^>]*\sdata-cms-' + attr + r'="([^"]+)"[^>]*>', fill_attr, page)

    # The homepage's search-engine data lists the social links too.
    def fill_same_as(m):
        urls = json.loads("[" + m.group(1) + "]")
        hosts = {"x.com": "twitter", "twitter.com": "twitter", "instagram.com": "instagram", "cosmos.so": "cosmos"}
        out = []
        for u in urls:
            host = re.sub(r"^https?://(www\.)?", "", u).split("/")[0]
            out.append(plain(data["social"][hosts[host]]) if host in hosts and data["social"].get(hosts[host]) else u)
        return '"sameAs": [\n' + ",\n".join("          " + json.dumps(u) for u in out) + "\n        ]"
    page = re.sub(r'"sameAs": \[(.*?)\]', fill_same_as, page, flags=re.S)

    path.write_text(page, encoding="utf-8")
    print(f"bake-site-text: {name} filled in")
