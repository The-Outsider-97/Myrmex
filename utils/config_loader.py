"""Validated settings, parsed and cached by SLAI's configuration repository when it is present."""
from __future__ import annotations

import copy
import threading
from pathlib import Path

from .myrmex_errors import ConfigurationError
from .myrmex_helpers import digest

DEFAULT_PATH = Path(__file__).resolve().parents[1] / "configs" / "myrmex.yaml"
SESSION = {  # name: (type, default, low, high) or (type, default, choices)
    "decision_cadence_ticks": (int, 90, 30, 1800),
    "decision_deadline_ticks": (int, 600, 30, 3600),
    "directive_lifetime_ticks": (int, 450, 60, 3600),
    "decision_timeout_s": (int, 30, 1, 120),
    "worker_timeout_s": (int, 30, 1, 120),
    "max_sessions": (int, 4, 1, 16),
    "max_share_per_site": (float, 0.6, 0.05, 1.0),
    "exploration_floor": (float, 0.2, 0.0, 0.95),
    "governance": (str, "off", ("off", "required")),
}


class ConfigLoader:
    def __init__(self, path=DEFAULT_PATH):
        self.path = Path(path).resolve()
        self._lock = threading.RLock()
        self._good = None
        self.host_backed = False

    def _read(self, force):
        try:
            from src.utils.configuration import bind_config
        except ImportError:
            import yaml

            self.host_backed = False
            with self.path.open(encoding="utf-8") as stream:
                return yaml.safe_load(stream) or {}
        self.host_backed = True
        data = bind_config(self.path).load(force_reload=force)
        data.pop("__config_path__", None)
        return data

    @staticmethod
    def validate(data):
        if not isinstance(data, dict) or set(data) - {"session", "models"}:
            raise ConfigurationError("Unknown configuration section")
        raw = data.get("session") or {}
        unknown = set(raw) - set(SESSION)
        if unknown:
            raise ConfigurationError(f"Unknown setting: {sorted(unknown)[0]}")
        session = {}
        for name, spec in SESSION.items():
            kind, value = spec[0], raw.get(name, spec[1])
            if kind is float and type(value) is int:
                value = float(value)
            ok = type(value) is kind and (value in spec[2] if kind is str else spec[2] <= value <= spec[3])
            if not ok:
                raise ConfigurationError(f"Invalid setting: {name}")
            session[name] = value
        if session["directive_lifetime_ticks"] < session["decision_cadence_ticks"]:
            raise ConfigurationError("directive_lifetime_ticks must not be shorter than decision_cadence_ticks")
        models = data.get("models") or {}
        if not isinstance(models, dict):
            raise ConfigurationError("models must be a mapping")
        return {"session": session, "models": models}

    def load(self, *, force=False):
        """The validated configuration. A failed reload keeps the last valid one and raises."""
        with self._lock:
            if self._good is None or force:
                try:
                    good = self.validate(self._read(force))
                except ConfigurationError:
                    raise
                except Exception as exc:
                    raise ConfigurationError("The configuration file could not be read", cause=exc) from exc
                self._good = good
            return copy.deepcopy(self._good)

    def invalidate(self):
        with self._lock:
            self._good = None

    def info(self):
        with self._lock:
            return {"path": self.path.name, "cached": self._good is not None, "hostRepository": self.host_backed,
                    "identity": digest(self._good)[:16] if self._good else None}
