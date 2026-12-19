#!/usr/bin/env python3
"""Check local links, anchors, and accidental absolute paths.

Run from anywhere:
    python tools/check_links.py
"""

from __future__ import annotations

import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"

SKIP_SCHEMES = {"http", "https", "mailto", "tel", "data", "javascript", "blob"}
TEXT_SUFFIXES = {
    ".html",
    ".css",
    ".js",
    ".py",
    ".md",
    ".txt",
    ".yml",
    ".yaml",
    ".json",
}
WINDOWS_PATH = re.compile(r"(?<![A-Za-z0-9])[A-Za-z]:[\\/]")
PLACEHOLDERS = ("{{STYLE}}", "{{APP_JS}}", "{{CONTENT}}")
MARKDOWN_LINK = re.compile(r"\]\(([^)]+)\)")


class RefParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.refs: list[tuple[str, str, str]] = []
        self.ids: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if values.get("id"):
            self.ids.add(values["id"] or "")
        for attr in ("href", "src"):
            value = values.get(attr)
            if value:
                self.refs.append((tag, attr, value))

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)


def is_local(ref: str) -> bool:
    if ref.startswith("#"):
        return False
    parts = urlsplit(ref)
    return not parts.scheme and not parts.netloc


def main() -> int:
    errors: list[str] = []

    if not INDEX.is_file():
        print("Missing index.html; run: python tools/build.py", file=sys.stderr)
        return 1

    index_html = INDEX.read_text(encoding="utf-8")
    for marker in PLACEHOLDERS:
        if marker in index_html:
            errors.append(f"Unresolved placeholder in index.html: {marker}")

    parser = RefParser()
    parser.feed(index_html)
    for tag, attr, ref in parser.refs:
        if ref.startswith("#"):
            if unquote(ref[1:]) not in parser.ids:
                errors.append(f"Missing anchor target: {ref}")
        elif is_local(ref):
            path = unquote(urlsplit(ref).path)
            target = ROOT / path
            if not target.exists():
                errors.append(f"Missing local file: {ref} ({tag} {attr})")

    for html_file in sorted((ROOT / "src").rglob("*.html")):
        part_parser = RefParser()
        part_parser.feed(html_file.read_text(encoding="utf-8"))
        for tag, attr, ref in part_parser.refs:
            if not ref.startswith("#") and is_local(ref):
                path = unquote(urlsplit(ref).path)
                if not (ROOT / path).exists():
                    errors.append(
                        f"Missing local file in {html_file.relative_to(ROOT)}: {ref} ({tag} {attr})"
                    )

    readme = ROOT / "README.md"
    if readme.is_file():
        for link in MARKDOWN_LINK.findall(readme.read_text(encoding="utf-8")):
            link = link.strip()
            if link.startswith(("http://", "https://", "#", "mailto:")):
                continue
            target = unquote(urlsplit(link).path)
            if target and not (ROOT / target).exists():
                errors.append(f"Missing local file in README.md: {link}")

    for path in ROOT.rglob("*"):
        if not path.is_file() or path.suffix.lower() in {".pdf", ".png", ".zip"}:
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES and path.name not in {".gitignore", ".nojekyll"}:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for number, line in enumerate(text.splitlines(), 1):
            if WINDOWS_PATH.search(line):
                errors.append(f"Possible absolute path in {path.relative_to(ROOT)}:{number}")

    if errors:
        print("Link/path check failed:", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1

    print(
        "OK: index.html anchors, README links, and local files resolve; "
        "no Windows absolute paths."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
