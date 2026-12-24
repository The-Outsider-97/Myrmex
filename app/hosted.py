"""Myrmex inside SLAI: the shared loopback server, shared errors and real SLAI agents."""
from __future__ import annotations

import secrets
import sys
from pathlib import Path

from applications.tools import slai
from applications.tools.server.http import Identity, LocalServer, ServerOptions
from applications.tools.server.launch import serve
from applications.tools.server.router import Router
from applications.tools.storage import default_data_dir

from .. import api
from ..utils.config_loader import ConfigLoader
from ..utils.model_loader import ModelLoader
from ..utils.myrmex_errors import SimulationError, ValidationError
from ..utils.myrmex_helpers import choice, integer
from .controllers import SlaiController
from .resources import build_client
from .sessions import SCENARIOS, SessionManager, node_path

IDENTITY = Identity("myrmex", "Myrmex")


class HostedApp:
    def __init__(self, config_path=None, database=None, controller=SlaiController):
        self.config = ConfigLoader(*([config_path] if config_path else []))
        settings = self.config.load()
        node_path()
        ModelLoader(settings["models"]).verify_all()
        self.database = Path(database) if database else default_data_dir("myrmex", "Myrmex") / "scores.sqlite3"
        self.probe = controller(settings["session"])
        self.sessions = SessionManager(settings, lambda: controller(settings["session"]))

    def close(self):
        self.sessions.shutdown()


def _score(value):
    try:
        return api.score_entry(value)
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


def build_router():
    router = Router()
    route = router.route

    def session(app, req):
        return app.sessions.get(req.params["sid"])

    @route("GET", "/api/health")
    def health(app, req):
        return {"status": "ready", "host": "slai", "sessions": len(app.sessions.sessions), "config": app.config.info()}

    @route("GET", "/api/agents")
    def agents(app, req):
        return {"agents": app.probe.readiness(), "governance": app.sessions.settings["governance"],
                "calls": app.probe.hub.health()}

    @route("GET", "/api/leaderboard")
    def board(app, req):
        return api.leaderboard(app.database)

    @route("POST", "/api/leaderboard")
    def score(app, req):
        return {"rank": api.leaderboard(app.database, _score(req.json()))}

    @route("POST", "/api/analyze")
    def analyze(app, req):
        try:
            return api.analysis(req.json())
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc

    @route("POST", "/api/sessions")
    def create(app, req):
        data = req.json()
        return app.sessions.create(mode=data.get("mode"), scenario=data.get("scenario"), seed=data.get("seed"),
                                   ant_cap=data.get("antCap", 250),
                                   options=data.get("options")).summary()

    @route("GET", "/api/sessions")
    def listing(app, req):
        return [s.summary() for s in list(app.sessions.sessions.values())]

    @route("GET", "/api/sessions/{sid}")
    def status(app, req):
        return session(app, req).summary()

    @route("DELETE", "/api/sessions/{sid}")
    def remove(app, req):
        app.sessions.close(req.params["sid"])
        return {"closed": True}

    @route("GET", "/api/sessions/{sid}/view")
    def view(app, req):
        return session(app, req).view()

    @route("GET", "/api/sessions/{sid}/observation")
    def observation(app, req):
        return session(app, req).observation(req.int_query("colony", 0, 0, 1))

    @route("POST", "/api/sessions/{sid}/control")
    def control(app, req):
        return session(app, req).control(req.json())

    @route("POST", "/api/sessions/{sid}/commands")
    def command(app, req):
        return session(app, req).human_command(req.json())

    @route("GET", "/api/sessions/{sid}/save")
    def save(app, req):
        return session(app, req).save()

    @route("POST", "/api/load")
    def load(app, req):
        return app.sessions.load(req.json(4 * 1024 * 1024)).summary()

    @route("POST", "/api/sessions/{sid}/replay")
    def replay(app, req):
        tick = req.json().get("tick")
        return session(app, req).replay(tick)

    @route("POST", "/api/experiments")
    def experiment(app, req):
        """Two seeded runs side by side. ``controller`` is "none" or "slai" (lock-step, so repeatable)."""
        runs = req.json().get("runs")
        if not isinstance(runs, list) or not 1 <= len(runs) <= 2:
            raise ValidationError("Give one or two runs")
        out = []
        for run in runs:
            if not isinstance(run, dict):
                raise ValidationError("Invalid run")
            scenario = choice(run.get("scenario"), "scenario", SCENARIOS)
            seed = integer(run.get("seed"), "seed", 1, 2147483646)
            ticks = integer(run.get("ticks"), "ticks", 30, 18000)
            mode = choice(run.get("controller", "none"), "controller", ("none", "slai"))
            options = run.get("options")
            if options is not None and not isinstance(options, dict):
                raise ValidationError("options must be an object")
            if mode == "slai":
                game = app.sessions.create(mode="slai_vs_slai" if scenario in ("duel", "pass", "lab") else "advisory",
                                           scenario=scenario, seed=seed, options=options)
                try:
                    if game.mode == "advisory":
                        raise ValidationError("A SLAI-controlled comparison needs a two-colony map")
                    game.step(ticks)
                    result = game.replay()
                    counters = game.counters
                finally:
                    app.sessions.close(game.id)
            else:
                from .sessions import run_replay

                try:
                    result = run_replay({"reset": {"scenario": scenario, "seed": seed, "options": options or {}}}, [],
                                        ticks, app.sessions.settings["worker_timeout_s"])
                except SimulationError as exc:
                    raise ValidationError(exc.message) from exc
                counters = None
            out.append({"scenario": scenario, "seed": seed, "ticks": ticks, "controller": mode,
                        "counters": counters, "hash": result["hash"], "observe": result["observe"]})
        return out

    return router


def check(app):
    """Problems that would stop an SLAI session, as plain lines. Empty when ready."""
    return [f"{row['label']}: {row.get('reason')}" for row in app.probe.readiness() if not row["available"]]


def make_server(app, client_dir, *, port=0, token=None):
    build_client(client_dir)
    options = ServerOptions(token=token or secrets.token_urlsafe(24), client_dir=Path(client_dir), port=port,
                            max_body_bytes=4 * 1024 * 1024)
    return LocalServer(app, IDENTITY, build_router(), options)


def run(args):
    root = slai.activate(slai.find_slai_root())
    if root is None:
        raise SystemExit("The SLAI checkout was not found. Set SLAI_ROOT, or use --standalone.")
    app = HostedApp()
    if args.check:
        problems = check(app)
        app.close()
        for line in problems:
            print(f"NOT READY  {line}", file=sys.stderr)
        if not problems:
            print("Myrmex resources, local server, Node worker and SLAI agents ready")
        return 1 if problems else 0
    import tempfile

    with tempfile.TemporaryDirectory(prefix="myrmex-client-") as client:
        server = make_server(app, client, port=args.port)
        url = f"{server.base_url}/?token={server.options.token}"
        notes = [f"SLAI agent not ready - {line}" for line in check(app)]
        return serve(server, title="Myrmex", version="SLAI host", url=url, notes=notes,
                     open_browser=not args.no_browser, on_close=app.close)
