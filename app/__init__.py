"""Local launcher. No service starts when this package is imported."""

import argparse
from pathlib import Path
import webbrowser

from .resources import build_page


def create_app(database=None):
    from flask import Flask
    if __package__ == "app":
        from api import register
    else:
        from ..api import register

    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 8192
    page = build_page()
    app.add_url_rule("/", "game", lambda: page)
    register(app, Path(database) if database else Path.home() / ".myrmex" / "scores.sqlite3")
    return app


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the Myrmex ant colony simulation")
    parser.add_argument("--port", type=int, default=8772, help="Local port (0 selects a free port)")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--standalone", action="store_true",
                        help="independent play only, without SLAI services (the default outside applications.Myrmex)")
    parser.add_argument("--slai", action="store_true", help="host inside SLAI (the default for applications.Myrmex)")
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--check", action="store_true", help="Check resources and server imports")
    actions.add_argument("--export", type=Path, metavar="FILE.html", help="Build an offline game")
    args = parser.parse_args(argv)
    if args.export:
        if args.export.suffix.lower() != ".html" or args.export.exists():
            parser.error("Choose a new .html file")
        page = build_page()
        args.export.parent.mkdir(parents=True, exist_ok=True)
        with args.export.open("x", encoding="utf-8", newline="\n") as out:
            out.write(page)
        print(args.export.resolve())
        return 0
    if not 0 <= args.port <= 65535:
        parser.error("Port must be between 0 and 65535")
    if args.standalone and args.slai:
        parser.error("Choose --slai or --standalone")
    if args.slai or (not args.standalone and __package__.startswith("applications.")):
        if not __package__.startswith("applications."):
            parser.error("Start SLAI mode from the SLAI folder: python -m applications.Myrmex")
        from .hosted import run

        return run(args)
    from werkzeug.serving import make_server
    app = create_app()
    if args.check:
        with app.test_client() as client:
            response = client.get("/")
            if response.status_code != 200 or b'id="cv"' not in response.data:
                raise RuntimeError("Client check failed")
        print("Myrmex resources and local server ready")
        return 0
    with make_server("127.0.0.1", args.port, app, threaded=True) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"Myrmex running at {url} (Ctrl+C to stop)", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0
