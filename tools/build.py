#!/usr/bin/env python3
"""Build the single-file site: src/ -> index.html.

Only the Python standard library is required.
"""

from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
OUTPUT = ROOT / "index.html"

PARTS = [
    "00-overview.html",
    "01-sound.html",
    "02-wave.html",
    "03-tuning.html",
    "04-rhythm.html",
    "05-harmony.html",
    "06-symmetry.html",
    "07-sets-neo.html",
    "08-serial-minimal.html",
    "09-machine.html",
    "10-review.html",
]


def main() -> None:
    shell = (SRC / "shell.html").read_text(encoding="utf-8")
    style = (SRC / "style.css").read_text(encoding="utf-8")
    app_js = (SRC / "app.js").read_text(encoding="utf-8")
    content = "\n".join(
        (SRC / "parts" / name).read_text(encoding="utf-8") for name in PARTS
    )

    html = shell.replace("{{STYLE}}", style)
    html = html.replace("{{APP_JS}}", app_js)
    html = html.replace("{{CONTENT}}", content)

    if "{{STYLE}}" in html or "{{APP_JS}}" in html or "{{CONTENT}}" in html:
        raise SystemExit("Build failed: unresolved template placeholder")

    OUTPUT.write_text(html, encoding="utf-8")
    print(f"Built {OUTPUT.name} ({len(html):,} characters)")


if __name__ == "__main__":
    main()
