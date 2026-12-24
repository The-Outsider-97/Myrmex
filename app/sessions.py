"""Authoritative SLAI sessions: one Node world each, validated commands, replay, save and load."""
from __future__ import annotations

import json
import queue
import shutil
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ..utils.myrmex_errors import (ActionError, LifecycleError, MyrmexError, ReplayError, SimulationError,
                                   StorageError, ValidationError, WorkerError, redact)
from ..utils.myrmex_helpers import TICKS_PER_SECOND, choice, digest, finite, integer

ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ("duel", "pass", "lab", "solo", "drought")
TWO_COLONY = ("duel", "pass", "lab")
MODES = {"advisory": ("advisory", None), "human_vs_slai": ("human", "slai"), "slai_vs_slai": ("slai", "slai")}
SPEEDS = (0.1, 0.25, 0.5, 1, 2, 4, 8, 16)
SAVE_VERSIONS = (1, 2)
CLASSIC = {"rules": 1}  # version 1 saves were played under these rules
PAINT_TOOLS = ("food", "nectar", "protein", "wall", "erase", "wipe", "remove", "lure", "trail", "spawn", "smite", "rough")
MAX_EVENTS = 20000
MAX_TICK = 2_000_000


def node_path():
    found = shutil.which("node")
    if not found:
        raise WorkerError("Node.js 18 or newer is required for SLAI sessions", hint="Install Node.js and restart Myrmex.")
    return found


class Worker:
    """The JSON-lines pipe to one simulation process. Every call is bounded in time."""

    def __init__(self, timeout):
        self.timeout, self._lock, self._next = timeout, threading.Lock(), 0
        self._lines = queue.Queue()
        self.process = subprocess.Popen(
            [node_path(), str(ROOT / "src" / "session-worker.mjs")], cwd=ROOT, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", bufsize=1)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        try:
            for line in self.process.stdout:
                self._lines.put(line)
        except (OSError, ValueError):  # closed while reading
            pass
        self._lines.put(None)

    def call(self, op, **args):
        with self._lock:
            self._next += 1
            try:
                self.process.stdin.write(json.dumps({"id": self._next, "op": op, "args": args}, allow_nan=False) + "\n")
                self.process.stdin.flush()
                line = self._lines.get(timeout=self.timeout)
            except (OSError, ValueError, queue.Empty) as exc:
                self.close()
                raise WorkerError("The simulation process stopped responding", cause=exc) from exc
            if line is None:
                raise WorkerError("The simulation process has exited")
            reply = json.loads(line)
            if reply.get("id") != self._next:
                self.close()
                raise WorkerError("The simulation process answered out of order")
            if not reply["ok"]:
                raise SimulationError(reply["error"])
            return reply["result"]

    def close(self):
        if self.process.poll() is None:
            try:
                self.process.stdin.close()
                self.process.wait(timeout=3)
            except (OSError, subprocess.TimeoutExpired):
                self.process.kill()
                self.process.wait(timeout=3)
        for pipe in (self.process.stdin, self.process.stdout):
            try:
                pipe.close()
            except OSError:
                pass


class Session:
    def __init__(self, settings, controller_factory, *, mode, scenario, seed, ant_cap=250, options=None,
                 source=None):
        choice(mode, "mode", MODES)
        choice(scenario, "scenario", SCENARIOS)
        integer(seed, "seed", 1, 2147483646)
        integer(ant_cap, "antCap", 10, 1000)
        if options is not None and not isinstance(options, dict):
            raise ValidationError("options must be an object")
        self.options = dict(options or {})
        self.width, self.height = (1440, 900) if self.options.get("size") == "large" else (960, 600)
        if mode != "advisory" and scenario not in TWO_COLONY:
            raise ValidationError("This mode needs a two-colony map")
        self.settings, self.mode, self.scenario, self.seed, self.ant_cap = settings, mode, scenario, seed, ant_cap
        self.id = uuid.uuid4().hex[:16]
        colonies = 2 if scenario in TWO_COLONY else 1
        self.owners = {i: owner for i, owner in enumerate(MODES[mode][:colonies]) if owner}
        self.controllers = {i: controller_factory() for i, owner in self.owners.items() if owner != "human"}
        for controller in self.controllers.values():
            controller.require_ready()
        self.lock = threading.RLock()
        self.worker = Worker(settings["worker_timeout_s"])
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="myrmex-decide")
        self.pending, self.seen_actions, self.history, self.advice = {}, set(), [], {}
        self.counters = {"applied": 0, "rejected": 0, "dropped": 0, "failed": 0}
        self.latencies, self.status, self.error = [], "paused", None
        self.speed, self.tick, self.result, self.budget_used = 1, 0, "", {}
        self.episode, self.closed = 1, False
        try:
            if source is None:
                reset = {"scenario": scenario, "seed": seed, "antCap": ant_cap, "options": self.options}
                try:
                    self.worker.call("reset", **reset)
                except SimulationError as exc:  # the engine is the one validator of round options
                    raise ValidationError(exc.message) from exc
                self.base = {"reset": reset}
                self.log = []
            else:
                self.base, self.log = source["base"], list(source["log"])
                state = self.worker.call("restore", data=source["checkpoint"])
                self.tick, self.result = state["tick"], state["result"]
            self.checkpoint = self.worker.call("checkpoint")
        except Exception:
            self.close()
            raise

    # ----------------------------------------------------------------- progression
    def _event(self, op, **args):
        if len(self.log) >= MAX_EVENTS:
            raise LifecycleError("The replay log is full; save and start a new session")
        self.log.append({"tick": self.tick, "op": op, "args": args})

    def _advance(self, ticks):
        state = self.worker.call("advance", ticks=ticks)
        self.tick, self.result = state["tick"], state["result"]
        if self.tick // 600 != (self.tick - ticks) // 600:
            self.checkpoint = self.worker.call("checkpoint")

    def _submit_due(self):
        cadence = self.settings["decision_cadence_ticks"]
        for colony, controller in self.controllers.items():
            if colony in self.pending or self.tick - self.budget_used.get(colony, -cadence) < cadence:
                continue
            observation = self.worker.call("observation", colony=colony)
            self.budget_used[colony] = self.tick
            future = self.pool.submit(self._timed_decision, controller, observation)
            self.pending[colony] = (future, self.episode, observation["tick"], time.monotonic())

    @staticmethod
    def _timed_decision(controller, observation):
        started = time.perf_counter()
        return controller.decide(observation), (time.perf_counter() - started) * 1000

    def _collect(self, wait=False):
        for colony, (future, episode, observed, started) in list(self.pending.items()):
            late = time.monotonic() - started > self.settings["decision_timeout_s"]
            if not (future.done() or wait or late):
                continue
            del self.pending[colony]
            try:
                if late and not future.done():
                    future.cancel()
                    raise ActionError("Decision timed out; the colony holds")
                decision, ms = future.result(timeout=self.settings["decision_timeout_s"])
            except Exception as exc:  # recorded and shown; the colony keeps no directive rather than a substitute
                self.counters["failed"] += 1
                self._record(colony, "failed", redact(getattr(exc, "message", exc)), observed)
                continue
            self.latencies = [*self.latencies[-199:], ms]
            command = {"episode": episode, "colony": colony, "observationTick": observed,
                       "actionId": uuid.uuid4().hex, "expires": observed + self.settings["decision_deadline_ticks"],
                       "shares": decision["shares"]}
            if self.owners[colony] == "advisory":
                # A person reads this before approving, so it stays valid longer than an automatic decision.
                command["expires"] = observed + 2 * self.settings["decision_deadline_ticks"]
                self.advice[colony] = {**command, "summary": decision["summary"], "evidence": decision["evidence"]}
                self._record(colony, "recommended", decision["summary"], observed, command["actionId"], decision["evidence"])
                continue
            try:
                self._apply(command, "slai", decision["summary"], decision["evidence"])
            except MyrmexError as exc:
                self.counters["dropped" if "expired" in exc.message else "rejected"] += 1
                self._record(colony, "rejected", exc.message, observed, command["actionId"], decision["evidence"])

    def _record(self, colony, status, summary, observed, action=None, evidence=()):
        self.history = [*self.history[-199:], {
            "tick": self.tick, "observationTick": observed, "colony": colony, "status": status,
            "summary": summary, "actionId": action, "evidence": list(evidence)}]

    def _apply(self, command, submitter, summary, evidence=()):
        colony = command["colony"]
        if command["episode"] != self.episode:
            raise ActionError("Command belongs to an earlier episode")
        if command["actionId"] in self.seen_actions:
            raise ActionError("Duplicate command")
        if self.tick > command["expires"]:
            raise ActionError("Command expired before it could be applied")
        if command["observationTick"] > self.tick:
            raise ActionError("Command refers to a future observation")
        allowed = {"slai": ("slai",), "human": ("human",), "apply": ("advisory",)}[submitter]
        if self.owners.get(colony) not in allowed:
            raise ActionError("This controller does not own that colony")
        if submitter != "human":
            refusal = self.controllers[colony].authorise(self.id, colony)
            if refusal:
                raise ActionError(refusal)
        directive = {"shares": command["shares"], "expires": self.tick + self.settings["directive_lifetime_ticks"]}
        try:
            self.worker.call("directive", colony=colony, directive=directive)
        except SimulationError as exc:
            raise ActionError(exc.message) from exc
        self.seen_actions.add(command["actionId"])
        self._event("directive", colony=colony, directive=directive)
        self.counters["applied"] += 1
        self._record(colony, "applied", summary, command["observationTick"], command["actionId"], evidence)

    def step(self, ticks=1):
        """Lock-step progression: decisions due now are awaited before the world moves."""
        with self.lock:
            self._usable()
            integer(ticks, "ticks", 1, 100000)
            integer(self.tick + ticks, "tick limit", 0, MAX_TICK)
            cadence = self.settings["decision_cadence_ticks"]
            while ticks > 0:
                self._submit_due()
                self._collect(wait=True)
                chunk = min(ticks, cadence - self.tick % cadence)
                self._advance(chunk)
                ticks -= chunk
            return self.summary()

    def pump(self, seconds):
        """Real-time progression; inference runs beside the tick loop, never inside it."""
        with self.lock:
            if self.status != "running" or self.closed:
                return
            try:
                self._collect()
                self._submit_due()
                self._carry = getattr(self, "_carry", 0) + seconds * TICKS_PER_SECOND * self.speed
                ticks = min(int(self._carry), 96)
                self._carry = min(self._carry - ticks, 96)
                if ticks:
                    had = self.result
                    self._advance(ticks)
                    if self.result and not had:
                        self.status = "paused"
                if self.tick >= MAX_TICK:
                    self.status = "paused"
            except MyrmexError as exc:
                self.status, self.error = "failed", exc.to_dict()

    def _usable(self):
        if self.closed:
            raise LifecycleError("The session is closed")
        if self.status == "failed":
            raise LifecycleError("The simulation failed; recover the session first")

    # ----------------------------------------------------------------- commands
    def control(self, data):
        with self.lock:
            action = data.get("action")
            if action == "recover":
                self.recover()
                return self.summary()
            self._usable()
            if action == "resume":
                self.status = "running"
            elif action == "pause":
                self.status = "paused"
            elif action == "speed":
                self.speed = choice(data.get("value"), "speed", SPEEDS)
            elif action == "step":
                self.status = "paused"
                self.step(1)
            elif action == "apply":
                advice = self.advice.pop(data.get("colony"), None)
                if advice is None:
                    raise ActionError("There is no recommendation to apply")
                try:
                    self._apply(advice, "apply", "Applied: " + advice["summary"], advice["evidence"])
                except ActionError as exc:
                    self.counters["rejected"] += 1
                    self._record(advice["colony"], "rejected", exc.message, advice["observationTick"], advice["actionId"])
            elif action == "rain":
                self._sandbox()
                self.worker.call("rain")
                self._event("rain")
            elif action in ("paint", "decay", "feeder"):
                self._sandbox()
                if action == "paint":
                    args = {"tool": choice(data.get("tool"), "tool", PAINT_TOOLS),
                            "x": finite(data.get("x"), "x", 0, self.width - 0.001), "y": finite(data.get("y"), "y", 0, self.height - 0.001),
                            "radius": integer(data.get("radius"), "radius", 1, 14),
                            "colony": integer(data.get("colony"), "colony", 0, 1)}
                elif action == "decay":
                    args = {"value": finite(data.get("value"), "decay", 0.98, 0.9995)}
                else:
                    args = {"id": integer(data.get("id"), "feeder", 0, 1), "grade": integer(data.get("grade"), "grade", 0, 2),
                            "limit": integer(data.get("limit"), "limit", 1, 8)}
                self.worker.call(action, **args)
                self._event(action, **args)
            else:
                raise ValidationError("Unknown control action")
            return self.summary()

    def _sandbox(self):
        if self.mode != "advisory":
            raise ActionError("Sandbox tools are disabled in competitive sessions")

    def human_command(self, data):
        with self.lock:
            self._usable()
            colony = integer(data.get("colony"), "colony", 0, 1)
            command = {
                "colony": colony, "episode": integer(data.get("episode"), "episode", 1, 10**9),
                "observationTick": integer(data.get("observationTick"), "observationTick", 0, MAX_TICK),
                "expires": integer(data.get("expires"), "expires", 0, MAX_TICK * 2),
                "actionId": data.get("actionId"), "shares": data.get("shares")}
            if data.get("sessionId") != self.id:
                raise ActionError("Command belongs to another session")
            if not isinstance(command["actionId"], str) or not 1 <= len(command["actionId"]) <= 64:
                raise ValidationError("Invalid actionId")
            if not isinstance(command["shares"], list) or len(command["shares"]) > 8:
                raise ValidationError("Invalid shares")
            command["expires"] = min(command["expires"], command["observationTick"] + self.settings["decision_deadline_ticks"])
            cadence = self.settings["decision_cadence_ticks"]
            if command["actionId"] not in self.seen_actions and self.tick - self.budget_used.get(colony, -cadence) < cadence:
                raise ActionError("One decision per cadence: the same budget SLAI has")
            self._apply(command, "human", "Human directive")
            self.budget_used[colony] = self.tick
            return self.summary()

    # ----------------------------------------------------------------- reading
    def observation(self, colony):
        with self.lock:
            self._usable()
            integer(colony, "colony", 0, 1)
            if self.mode != "advisory" and self.owners.get(colony) != "human":
                raise ActionError("Only your own colony's knowledge is visible")
            return self.worker.call("observation", colony=colony)

    def view(self):
        with self.lock:
            self._usable()
            viewpoint = 0 if self.mode == "human_vs_slai" else None
            return {"session": self.summary(), "view": self.worker.call("view", viewpoint=viewpoint)}

    def summary(self):
        ms = sorted(self.latencies)
        return {
            "id": self.id, "options": self.options, "episode": self.episode, "mode": self.mode, "scenario": self.scenario, "seed": self.seed,
            "tick": self.tick, "result": self.result, "status": self.status, "speed": self.speed, "error": self.error,
            "owners": {str(k): v for k, v in self.owners.items()}, "counters": dict(self.counters),
            "latencyMs": {"calls": len(ms), "median": round(ms[len(ms) // 2], 1) if ms else None,
                          "max": round(ms[-1], 1) if ms else None},
            "inFlight": len(self.pending), "advice": {str(k): v["summary"] for k, v in self.advice.items()},
            "history": self.history[-20:],
        }

    # ----------------------------------------------------------------- save, replay, recovery
    def save(self):
        with self.lock:
            self._usable()
            body = {"format": "myrmex-save", "version": 2, "options": self.options, "mode": self.mode, "scenario": self.scenario,
                    "seed": self.seed, "antCap": self.ant_cap, "tick": self.tick,
                    "checkpoint": self.worker.call("checkpoint"), "base": self.base, "log": self.log,
                    "hash": self.worker.call("hash")}
            return {**body, "sha256": digest(body)}

    def replay(self, tick=None):
        """Re-run recorded decisions in a fresh world. No controller or agent is involved."""
        with self.lock:
            self._usable()
            target = self.tick if tick is None else integer(tick, "tick", 0, self.tick)
            base, log, expected = self.base, list(self.log), self.worker.call("hash")
        return run_replay(base, log, target, self.settings["worker_timeout_s"],
                          expected if target == self.tick else None)

    def recover(self):
        """Replace a dead world with the last automatic checkpoint."""
        worker = Worker(self.settings["worker_timeout_s"])
        state = worker.call("restore", data=self.checkpoint)
        self.worker.close()
        self.worker, self.tick, self.result = worker, state["tick"], state["result"]
        self.log = [e for e in self.log if e["tick"] < self.tick]
        self.pending.clear()
        self.episode += 1
        self.status, self.error = "paused", None

    def close(self):
        with self.lock:
            self.closed, self.status = True, "closed"
            self.pool.shutdown(wait=False, cancel_futures=True)
            self.worker.close()


def run_replay(base, log, target, timeout, expected=None):
    worker = Worker(timeout)
    try:
        if "reset" in base:
            tick = worker.call("reset", **base["reset"])["tick"]
        else:
            tick = worker.call("restore", data=base["checkpoint"])["tick"]
        for event in log:
            if event["tick"] > target:
                break
            if event["tick"] < tick:
                raise ReplayError("The replay log is out of order")
            if event["tick"] > tick:
                tick = worker.call("advance", ticks=event["tick"] - tick)["tick"]
            if event["op"] not in ("directive", "paint", "rain", "decay", "feeder"):
                raise ReplayError("The replay log holds an unknown operation")
            worker.call(event["op"], **event["args"])
        if target > tick:
            worker.call("advance", ticks=target - tick)
        found = worker.call("hash")
        return {"tick": target, "hash": found, "matches": None if expected is None else found == expected,
                "events": sum(1 for e in log if e["tick"] <= target), "observe": worker.call("observe"),
                "view": worker.call("view", viewpoint=None)}
    finally:
        worker.close()


class SessionManager:
    def __init__(self, config, controller_factory):
        self.settings = config["session"]
        self.factory = controller_factory
        self.sessions, self.lock = {}, threading.RLock()
        self._stop = threading.Event()
        self._clock = threading.Thread(target=self._run, daemon=True, name="myrmex-clock")
        self._clock.start()

    def _run(self):
        last = time.monotonic()
        while not self._stop.wait(0.05):
            now = time.monotonic()
            elapsed, last = min(now - last, 0.2), now
            for session in list(self.sessions.values()):
                try:
                    session.pump(elapsed)
                except Exception as exc:  # one broken session must not stop the others
                    session.status, session.error = "failed", {"code": "simulation", "message": redact(exc)}

    def create(self, **options):
        with self.lock:
            if len(self.sessions) >= self.settings["max_sessions"]:
                raise LifecycleError("Too many open sessions; close one first")
            session = Session(self.settings, self.factory, **options)
            self.sessions[session.id] = session
            return session

    def get(self, key):
        session = self.sessions.get(key)
        if session is None:
            raise LifecycleError("That session does not exist")
        return session

    def load(self, data):
        """Open a saved game as a new session. A damaged file changes nothing."""
        if not isinstance(data, dict) or data.get("format") != "myrmex-save" or data.get("version") not in SAVE_VERSIONS:
            raise StorageError("Not a Myrmex save, or an unsupported version")
        body = {k: v for k, v in data.items() if k != "sha256"}
        try:
            if digest(body) != data.get("sha256"):
                raise StorageError("The save file is damaged (checksum mismatch)")
            source = {"checkpoint": body["checkpoint"], "base": body["base"], "log": body["log"]}
            if body["version"] == 1:
                options = dict(CLASSIC)
                if "reset" in source["base"]:  # so that replay uses the rules the game was played under
                    source["base"] = {"reset": {**source["base"]["reset"], "options": dict(CLASSIC)}}
            else:
                options = body["options"]
            return self.create(mode=body["mode"], scenario=body["scenario"], seed=body["seed"],
                               ant_cap=body["antCap"], options=options, source=source)
        except (KeyError, TypeError, ValueError, SimulationError) as exc:
            raise StorageError("The save file is damaged", cause=exc) from exc

    def close(self, key):
        with self.lock:
            session = self.get(key)
            del self.sessions[key]
        session.close()

    def shutdown(self):
        self._stop.set()
        self._clock.join(timeout=2)
        for key in list(self.sessions):
            self.close(key)
