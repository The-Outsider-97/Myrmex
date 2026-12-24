"""SLAI-hosted sessions. Needs the SLAI checkout around this folder and SLAI's Python environment."""
import copy
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

# The checkout root goes last so this application's own packages keep winning.
for parent in Path(__file__).resolve().parents:
    if (parent / "src" / "utils" / "sldc.py").is_file():
        sys.path.append(str(parent))
        break

try:
    from applications.tools.errors import AppError
    from applications.Myrmex.app.controllers import SlaiController
    from applications.Myrmex.app.hosted import HostedApp, make_server
    from applications.Myrmex.utils.myrmex_errors import ActionError, LifecycleError, MyrmexError, StorageError, ValidationError
    from applications.Myrmex.utils.myrmex_helpers import digest
except ImportError as exc:  # standalone checkout
    raise unittest.SkipTest(f"SLAI host is not importable: {exc}")


class Stub:
    """Failure-path double only. Integration tests below use the real agents."""

    behaviour = "ok"

    def __init__(self, settings):
        self.settings = settings

    def readiness(self):
        return []

    def require_ready(self):
        pass

    def decide(self, observation):
        if Stub.behaviour == "raise":
            raise RuntimeError("agent broke")
        if Stub.behaviour == "hang":
            time.sleep(3)
        return {"shares": [{"site": 999, "share": 0.5}] if Stub.behaviour == "illegal" else [],
                "summary": "stub", "evidence": []}

    def authorise(self, session_id, colony):
        return "Governance BLOCK: test rule" if Stub.behaviour == "denied" else None


class Base(unittest.TestCase):
    controller = Stub

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        Stub.behaviour = "ok"
        self.app = HostedApp(database=self.dir / "s.db", controller=self.controller)
        self.addCleanup(self.app.close)

    def session(self, mode="slai_vs_slai", scenario="duel", seed=975):
        return self.app.sessions.create(mode=mode, scenario=scenario, seed=seed)


class CommandBoundary(Base):
    def command(self, game, **changes):
        seen = game.observation(0)
        return {"sessionId": game.id, "episode": game.episode, "colony": 0, "observationTick": seen["tick"],
                "expires": seen["tick"] + 600, "actionId": "a1", "shares": [], **changes}

    def test_rejections_leave_the_world_unchanged(self):
        game = self.session("human_vs_slai")
        game.step(1200)
        before = game.worker.call("hash")
        for changes in ({"sessionId": "other"}, {"episode": 7}, {"colony": 1}, {"expires": 10},
                        {"shares": [{"site": 999, "share": 0.1}]}, {"observationTick": 5000}):
            with self.assertRaises(ActionError, msg=changes):
                game.human_command(self.command(game, **changes))
        self.assertEqual(game.worker.call("hash"), before)
        game.human_command(self.command(game))
        with self.assertRaisesRegex(ActionError, "Duplicate"):
            game.human_command(self.command(game))
        with self.assertRaisesRegex(ActionError, "cadence"):
            game.human_command(self.command(game, actionId="a2"))
        with self.assertRaisesRegex(ActionError, "Sandbox"):
            game.control({"action": "rain"})
        with self.assertRaises(ActionError):
            game.observation(1)

    def test_denied_illegal_and_failed_decisions_hold(self):
        for behaviour, counter in (("denied", "rejected"), ("illegal", "rejected"), ("raise", "failed")):
            Stub.behaviour = behaviour
            game = self.session()
            game.step(300)
            self.assertEqual(game.counters["applied"], 0, behaviour)
            self.assertGreater(game.counters[counter], 0, behaviour)
            self.assertEqual(game.log, [], behaviour)
            self.app.sessions.close(game.id)

    def test_slow_decision_times_out_without_stalling_the_world(self):
        Stub.behaviour = "hang"
        game = self.session()
        game.settings = {**game.settings, "decision_timeout_s": 1}
        game.control({"action": "resume"})
        time.sleep(2.0)
        self.assertGreater(game.tick, 30)
        self.assertGreater(game.counters["failed"], 0)
        self.assertEqual(game.counters["applied"], 0)

    def test_worker_death_recovery(self):
        game = self.session()
        game.step(900)
        game.worker.process.kill()
        game.control({"action": "resume"})
        deadline = time.time() + 10
        while game.status != "failed" and time.time() < deadline:
            time.sleep(0.05)
        self.assertEqual(game.status, "failed")
        with self.assertRaises(LifecycleError):
            game.step(1)
        game.control({"action": "recover"})
        self.assertEqual((game.status, game.episode), ("paused", 2))
        game.step(90)
        self.assertTrue(game.replay()["matches"])

    def test_save_load_and_damage(self):
        game = self.session()
        game.step(700)
        saved = json.loads(json.dumps(game.save()))
        other = self.app.sessions.load(saved)
        game.step(400)
        other.step(400)
        self.assertEqual(game.worker.call("hash"), other.worker.call("hash"))
        self.assertTrue(other.replay()["matches"])
        count = len(self.app.sessions.sessions)
        for broken in ({}, {**saved, "tick": 1}, {**saved, "version": 3}):
            with self.assertRaises(StorageError):
                self.app.sessions.load(broken)
        self.assertEqual(len(self.app.sessions.sessions), count)

    def test_version_one_save_keeps_classic_rules(self):
        game = self.app.sessions.create(mode="slai_vs_slai", scenario="duel", seed=975, options={"rules": 1})
        game.step(700)
        saved = json.loads(json.dumps(game.save()))
        old = {k: v for k, v in saved.items() if k not in ("sha256", "options")}
        old["version"] = 1
        old["base"] = {"reset": {k: v for k, v in old["base"]["reset"].items() if k != "options"}}
        old["sha256"] = digest(old)
        other = self.app.sessions.load(old)
        self.assertEqual(other.options, {"rules": 1})
        self.assertEqual(game.worker.call("hash"), other.worker.call("hash"))
        self.assertTrue(other.replay()["matches"])

    def test_round_options_survive_save_load_and_replay(self):
        options = {"species": ["solenopsis", "formica"], "size": "large", "weather": True, "predators": True,
                   "growth": True, "victory": {"metric": "sugar", "target": 400}}
        game = self.app.sessions.create(mode="slai_vs_slai", scenario="duel", seed=7, options=options)
        game.step(2700)
        self.assertTrue(game.replay()["matches"])
        other = self.app.sessions.load(json.loads(json.dumps(game.save())))
        self.assertEqual(other.options, options)
        game.step(600)
        other.step(600)
        self.assertEqual(game.worker.call("hash"), other.worker.call("hash"))
        count = len(self.app.sessions.sessions)
        for bad in ({"species": ["ant", "ant"]}, {"nope": 1}, []):
            with self.assertRaises(ValidationError):
                self.app.sessions.create(mode="slai_vs_slai", scenario="duel", seed=7, options=bad)
        self.assertEqual(len(self.app.sessions.sessions), count)

    def test_limits_and_shutdown(self):
        games = [self.session() for _ in range(4)]
        with self.assertRaises(LifecycleError):
            self.session()
        with self.assertRaises(MyrmexError):
            self.app.sessions.get("missing")
        self.app.close()
        self.assertTrue(all(g.worker.process.poll() is not None for g in games))


class RealAgents(Base):
    controller = SlaiController

    def test_two_isolated_slai_colonies_and_replay_without_them(self):
        game = self.session()
        first, second = game.controllers[0], game.controllers[1]
        self.assertIsNot(first.hub.require("optimization"), second.hub.require("optimization"))
        # SLAI's SharedMemory is process-wide, so isolation is shown by behaviour: the rival's call changes nothing.
        game.step(1200)
        mine, rival = game.worker.call("observation", colony=0), game.worker.call("observation", colony=1)
        alone = first.decide(mine)["shares"]
        second.decide(rival)
        self.assertEqual(first.decide(mine)["shares"], alone)
        game.step(1200)
        self.assertEqual((game.counters["failed"], game.counters["rejected"]), (0, 0))
        applied = {h["colony"] for h in game.history if h["status"] == "applied" and h["evidence"]}
        self.assertEqual(applied, {0, 1})
        self.assertTrue(any(e["args"]["directive"]["shares"] for e in game.log))
        game.controllers.clear()  # replay has nothing to call
        self.assertTrue(game.replay()["matches"])
        control = self.app.sessions.create(mode="advisory", scenario="duel", seed=975)
        control.step(2400)
        self.assertNotEqual(control.worker.call("hash"), game.worker.call("hash"))

    def test_advice_changes_nothing_until_applied(self):
        game = self.session("advisory")
        game.step(1800)
        self.assertEqual(game.log, [])
        game.control({"action": "apply", "colony": 0})
        self.assertEqual(game.counters["applied"], 1)


class Http(Base):
    def test_token_marker_origin_and_validation(self):
        server = make_server(self.app, self.dir / "client", token="t0ken")
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))

        def ask(method, path, body=None, headers=None):
            connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=20)
            base = {"Cookie": "slai_myrmex_token=t0ken", "X-SLAI-Myrmex": "1", "Content-Type": "application/json"}
            base.update(headers or {})
            connection.request(method, path, body, {k: v for k, v in base.items() if v is not None})
            reply = connection.getresponse()
            out = reply.status, reply.read()
            connection.close()
            return out

        self.assertEqual(ask("GET", "/api/health")[0], 200)
        self.assertEqual(ask("GET", "/api/health", headers={"Cookie": None})[0], 401)
        self.assertEqual(ask("GET", "/api/health", headers={"Host": "evil.test"})[0], 401)
        make = json.dumps({"mode": "slai_vs_slai", "scenario": "duel", "seed": 1})
        self.assertEqual(ask("POST", "/api/sessions", make, {"X-SLAI-Myrmex": None})[0], 401)
        self.assertEqual(ask("POST", "/api/sessions", make, {"Origin": "http://evil.test"})[0], 401)
        for bad in ("[]", "{", json.dumps({"mode": "root", "scenario": "duel", "seed": 1}),
                    json.dumps({"mode": "slai_vs_slai", "scenario": "../x", "seed": 1})):
            self.assertEqual(ask("POST", "/api/sessions", bad)[0], 400, bad)
        self.assertEqual(ask("POST", "/api/load", "{}")[0], 400)
        status, body = ask("POST", "/api/sessions", make)
        self.assertEqual(status, 200)
        key = json.loads(body)["data"]["id"]
        self.assertEqual(ask("GET", f"/api/sessions/{key}/view")[0], 200)
        self.assertEqual(ask("POST", "/api/eval", "{}")[0], 404)
        self.assertEqual(ask("GET", "/../configs/myrmex.yaml")[0], 404)
        self.assertEqual(ask("DELETE", f"/api/sessions/{key}")[0], 200)


class Launch(unittest.TestCase):
    def test_default_data_location_needs_no_argument(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"XDG_DATA_HOME": home, "LOCALAPPDATA": home}):
            app = HostedApp(controller=Stub)
            try:
                self.assertEqual(app.database.name, "scores.sqlite3")
                self.assertIn(Path(home), app.database.parents)
            finally:
                app.close()


if __name__ == "__main__":
    unittest.main()
