"""Assemble the same self-contained client for HTTP and offline play."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app" / "resources"


def _sections() -> tuple[str, str, str]:
    manifest = json.loads((ROOT / "configs/bundle.json").read_text(encoding="utf-8"))
    sections = manifest["simulation"] + manifest["client"]
    if len(set(sections)) != len(sections):
        raise ValueError("Duplicate script in bundle manifest")
    scripts = []
    for path in sections:
        source = (ROOT / path).resolve()
        if not source.is_relative_to(ROOT) or source.suffix != ".js":
            raise ValueError(f"Invalid script path {path}")
        scripts.append(f"// {path}\n" + source.read_text(encoding="utf-8"))
    script = '(() => {\n"use strict";\n' + "\n".join(scripts) + "\n})();"
    css = (ASSETS / "theme.css").read_text(encoding="utf-8")
    page = (ASSETS / "index.html").read_text(encoding="utf-8")
    return page, css, script


def build_page() -> str:
    page, css, script = _sections()
    for key, value, closing in [("THEME", css, "</style"), ("GAME", script, "</script")]:
        marker = f"/* {key} */"
        if page.count(marker) != 1 or closing in value.lower():
            raise ValueError(f"Invalid inline section {key}")
        page = page.replace(marker, value)
    return page


def build_client(folder) -> None:
    """The same page with external script and style, as the shared server's content policy requires."""
    page, css, script = _sections()
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    page = page.replace("<style>/* THEME */</style>", '<link rel="stylesheet" href="/theme.css">')
    page = page.replace("<script>/* GAME */</script>", '<script src="/game.js"></script>')
    page = page.replace('<html lang="en">', '<html lang="en" data-host="slai">')
    for name, text in (("index.html", page), ("theme.css", css), ("game.js", script)):
        (folder / name).write_text(text, encoding="utf-8", newline="\n")
