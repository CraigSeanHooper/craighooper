#!/usr/bin/env python3
"""Check the website's own pages and stylesheets against Foundations.

Run from the repo root:   python3 scripts/check-tokens.py [path/to/design-system/foundations-tokens.css]

It reports:
  1. var(--name) that nothing defines (a token renamed or removed from Foundations).
  2. Raw colours (#hex, rgb(), hsl()) and raw sizes (px, rem, em) in the site's CSS.
     Media queries and comments are skipped. A value that is deliberately raw (image or
     frame dimensions, artwork, the shadow filters) carries a comment on the same line
     starting "raw ok:" with the reason.
  3. Text-style classes in the pages (h1, body-…, link-…, button…) that no stylesheet defines.
  4. font-feature-settings that leave out one of Melange's three features.
  5. If given Design System's foundations-tokens.css: whether the site's copy still matches it.

Lab tools (lab/) are their own parts and are not checked here.
Exits with 1 if anything is found, so it can sit in front of a publish.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = ["index.html", "404.html", "site-watcher/index.html",
         "texture-generator/index.html", "photo-gallery/index.html"]
SITE_CSS = ["styles.css", "404.css"]           # the site's own: checked for raw values
FOUNDATIONS_CSS = ["foundations-tokens.css", "foundations-components.css"]  # copied from Design System
FEATURES = ["salt", "ss08", "ss10"]
TEXT_STYLE = re.compile(r"^(h[1-6]|body|link|caption|label|button)(-|$)")

problems = []


def report(path, line, msg):
    problems.append(f"{path}:{line}: {msg}")


def strip_comments(text):
    """Blank out /* … */ comments, keeping line numbers."""
    return re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group()), text, flags=re.S)


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def inline_css(html):
    """<style> blocks and style="" attributes from a page, with their line numbers."""
    out = []
    for m in re.finditer(r"<style[^>]*>(.*?)</style>", html, flags=re.S):
        out.append((html.count("\n", 0, m.start(1)) + 1, m.group(1)))
    for m in re.finditer(r'style="([^"]*)"', html):
        out.append((html.count("\n", 0, m.start()) + 1, m.group(1)))
    return out


# Everything defined: custom properties and classes, across all CSS the pages load.
all_css = {rel: read(rel) for rel in SITE_CSS + FOUNDATIONS_CSS if (ROOT / rel).exists()}
pages = {rel: read(rel) for rel in PAGES if (ROOT / rel).exists()}
sources = dict(all_css)
for rel, html in pages.items():
    for _, css in inline_css(html):
        sources[rel] = sources.get(rel, "") + "\n" + css

defined_vars, defined_classes = set(), set()
for js in [*(ROOT / "assets").glob("*.js"), *ROOT.glob("foundations-*.js")]:   # values the scripts set while the page runs
    defined_vars |= set(re.findall(r"setProperty\(\s*[\"'](--[\w-]+)", js.read_text(encoding="utf-8")))
for text in sources.values():
    clean = strip_comments(text)
    defined_vars |= set(re.findall(r"(--[\w-]+)\s*:", clean))
    defined_classes |= set(re.findall(r"\.(-?[_a-zA-Z][\w-]*)", clean))


def check_css(rel, text, first_line=1, raw=True):
    raw_lines = text.split("\n")
    clean = strip_comments(text).split("\n")
    in_media_depth = None
    for i, line in enumerate(clean):
        n = first_line + i
        for name in re.findall(r"var\(\s*(--[\w-]+)", line):
            if name not in defined_vars:
                report(rel, n, f"{name} is not defined anywhere (renamed or removed from Foundations?)")
        if "font-feature-settings" in line:
            missing = [f for f in FEATURES if f'"{f}"' not in line]
            if missing:
                report(rel, n, f"font-feature-settings leaves out {', '.join(missing)}")
        if not raw:
            continue
        if line.lstrip().startswith("@media") or line.lstrip().startswith("@font-face"):
            continue
        if "raw ok:" in raw_lines[i]:
            continue
        values = re.findall(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|(?<![\w.-])-?\d*\.?\d+(?:px|rem|em)\b", line)
        values = [v for v in values if not re.fullmatch(r"-?0*\.?0+(px|rem|em)", v)]  # 0px is fine
        if values:
            report(rel, n, f"raw value {', '.join(sorted(set(values)))}: use a Foundations token, "
                           "or add a 'raw ok: <reason>' comment if it isn't a design decision")


for rel in SITE_CSS:
    if rel in all_css:
        check_css(rel, all_css[rel])
for rel in FOUNDATIONS_CSS:
    if rel in all_css:
        check_css(rel, all_css[rel], raw=False)

for rel, html in pages.items():
    for line_no, css in inline_css(html):
        check_css(rel, css, first_line=line_no)
    for m in re.finditer(r'class="([^"]*)"', html):
        n = html.count("\n", 0, m.start()) + 1
        for cls in m.group(1).split():
            if TEXT_STYLE.match(cls) and cls not in defined_classes:
                report(rel, n, f"class {cls} isn't in Foundations or the site's CSS")
    for m in re.finditer(r'href="/(foundations-[\w-]+\.css)', html):
        if not (ROOT / m.group(1)).exists():
            report(rel, html.count("\n", 0, m.start()) + 1, f"loads {m.group(1)}, which isn't in the repo")

if len(sys.argv) > 1:
    source = Path(sys.argv[1])
    if source.read_bytes() != (ROOT / "foundations-tokens.css").read_bytes():
        report("foundations-tokens.css", 1, f"differs from {source}: copy it over and raise its ?v=")

if problems:
    print("\n".join(problems))
    print(f"\n{len(problems)} problem(s).")
    sys.exit(1)
print("Token check passed.")
