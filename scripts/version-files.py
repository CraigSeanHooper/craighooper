"""Give every file the pages load a version made from its contents, so browsers can keep it.

Netlify runs this last on every deploy (see netlify.toml), once the pages are final.
It finds each stylesheet, script, font, picture and data file the pages, stylesheets and
scripts load, and writes ?v=<version> on the end of its address. The version comes from the
file's contents: it changes when the file does, and is the same on every page. Then it adds
a rule to _headers for each of those files, telling browsers to keep it for a year.

The ?v= numbers in the repo are placeholders; nobody needs to raise them.

Not kept for a year, so browsers still check them each time: the pages themselves, the icons
that _redirects also serves without a version, the gallery's own photos, and any file still
mentioned somewhere without a version (listed when this runs).

It only changes Netlify's copy during the deploy. To preview locally, run it on a
copy of the site: python3 scripts/version-files.py <site folder>
"""
import hashlib
import re
import sys
from pathlib import Path

root = (Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent).resolve()
CODE = {".html", ".css", ".js"}
MARK = "\n# Added by scripts/version-files.py on each deploy\n"

ADDRESS = r"[\w./-]+\.\w+"
VERSION = r"(?:\?v=[\w-]+)?"
QUOTED = re.compile(rf"""(?<=["'])({ADDRESS}){VERSION}(?=(?:\#[\w-]+)?["'])""")
CSS_URL = re.compile(rf"""(?<=url\()({ADDRESS}){VERSION}(?=(?:\#[\w-]+)?\))""")
SRCSET = re.compile(r'(srcset=")([^"]*)(")')
SRCSET_ITEM = re.compile(rf"(?<![^\s,])({ADDRESS}){VERSION}(?=\s|,|$)")
COMMENTS = re.compile(r"<!--.*?-->|/\*.*?\*/|^\s*//[^\n]*|\s//\s[^\n]*", re.S | re.M)

redirects = (root / "_redirects").read_text(encoding="utf-8")
unversioned = {root / t.lstrip("/") for t in re.findall(r"^/\S+\s+(/\S+)\s+200\b", redirects, re.M)}

versions = {}   # file -> its version
working = []    # files being worked on, to catch two that load each other


def target(address, source):
    """The file an address points at, or None if it isn't one to version."""
    if source.suffix == ".js" and not address.startswith(("/", "./", "../")):
        return None
    file = root / address.lstrip("/") if address.startswith("/") else source.parent / address
    file = file.resolve()
    if not file.is_file() or root not in file.parents or file.suffix == ".html" or file in unversioned:
        return None
    return file


def fill_in(source):
    """Write versions into one page, stylesheet or script."""
    def add(m):
        file = target(m.group(1), source)
        return f"{m.group(1)}?v={version(file)}" if file else m.group(0)

    text = source.read_text(encoding="utf-8")
    new = SRCSET.sub(lambda m: m.group(1) + SRCSET_ITEM.sub(add, m.group(2)) + m.group(3), text)
    new = CSS_URL.sub(add, QUOTED.sub(add, new))
    if new != text:
        source.write_text(new, encoding="utf-8")


def version(file):
    if file not in versions:
        if file in working:
            sys.exit(f"version-files: {file.relative_to(root)} loads itself, through another file")
        working.append(file)
        if file.suffix in CODE:
            fill_in(file)   # first, so a new font also gives its stylesheet a new version
        working.pop()
        versions[file] = hashlib.sha256(file.read_bytes()).hexdigest()[:10]
    return versions[file]


pages = [p for p in sorted(root.rglob("*.html")) if ".git" not in p.parts]
for page in pages:
    fill_in(page)

# A file also loaded without its version could get stuck on an old copy, so don't keep it.
keep = dict(versions)
for source in pages + [f for f in versions if f.suffix in CODE]:
    text = COMMENTS.sub("", source.read_text(encoding="utf-8"))
    for file, v in versions.items():
        if file in keep and re.search(rf"(?<![\w-]){re.escape(file.name)}(?!\?v={v})", text):
            # Another file with the same name is fine, if this mention has that one's version.
            twins = "|".join(versions[f] for f in versions if f.name == file.name)
            if re.search(rf"(?<![\w-]){re.escape(file.name)}(?!\?v=(?:{twins}))", text):
                del keep[file]
                print(f"version-files: not kept, {file.relative_to(root)} is loaded without a version "
                      f"in {source.relative_to(root)}")

headers = root / "_headers"
rules = "".join(f"/{f.relative_to(root).as_posix()}\n  Cache-Control: public, max-age=31536000, immutable\n"
                for f in sorted(keep))
headers.write_text(headers.read_text(encoding="utf-8").split(MARK)[0] + MARK + rules, encoding="utf-8")
print(f"version-files: {len(keep)} files versioned and kept by browsers")
