"""Myrmex failures. Inside SLAI they are ``applications.tools.errors.AppError`` subclasses."""
from __future__ import annotations

import re

try:  # One hierarchy with the host, so the shared server renders these without translation.
    from applications.tools.errors import AppError
except ImportError:  # Independent play has no SLAI checkout.
    class AppError(Exception):
        status, code = 500, "error"

        def __init__(self, message, *, details=None, hint=None):
            super().__init__(message)
            self.message, self.details, self.hint = message, details or {}, hint

        def to_dict(self):
            out = {"code": self.code, "message": self.message}
            if self.hint:
                out["hint"] = self.hint
            if self.details:
                out["details"] = self.details
            return out

_SECRET = re.compile(r"(?i)((?:key|token|secret|password|cookie)\w*\s*[=:]\s*)\S+")
_PATH = re.compile(r"(?:[A-Za-z]:\\|/)(?:[^\s'\"\\/:]+[\\/])+")


def redact(text: object) -> str:
    return _PATH.sub(".../", _SECRET.sub(r"\1[redacted]", str(text)))[:400]


class MyrmexError(AppError):
    status, code, severity, retryable = 500, "myrmex_error", "error", False

    def __init__(self, message, *, context=None, cause=None, hint=None):
        details = {"severity": self.severity, "retryable": self.retryable}
        details.update({k: redact(v) for k, v in (context or {}).items()})
        super().__init__(redact(message), details=details, hint=hint)
        self.internal_cause = cause
        self.__cause__ = cause


def _kind(name, status, code, retryable=False, severity="error"):
    return type(name, (MyrmexError,), {"status": status, "code": code, "retryable": retryable, "severity": severity})


ConfigurationError = _kind("ConfigurationError", 500, "configuration")
ValidationError = _kind("ValidationError", 400, "validation", severity="warning")
LifecycleError = _kind("LifecycleError", 409, "lifecycle", severity="warning")
WorkerError = _kind("WorkerError", 503, "worker", retryable=True)
ModelError = _kind("ModelError", 503, "model")
ObservationError = _kind("ObservationError", 400, "observation", severity="warning")
ActionError = _kind("ActionError", 409, "action", severity="warning")
ReplayError = _kind("ReplayError", 409, "replay")
StorageError = _kind("StorageError", 400, "storage")
SimulationError = _kind("SimulationError", 500, "simulation")
AgentUnavailable = _kind("AgentUnavailable", 503, "agent_unavailable", retryable=True)
