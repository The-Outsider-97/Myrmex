"""Assemble the same self-contained client for HTTP and offline play."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app" / "resources"


def build_page() -> str:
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
    for key, value, closing in [("THEME", css, "</style"), ("GAME", script, "</script")]:
        marker = f"/* {key} */"
        if page.count(marker) != 1 or closing in value.lower():
            raise ValueError(f"Invalid inline section {key}")
        page = page.replace(marker, value)
    return page
