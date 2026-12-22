"""Small game-specific helpers. Shared storage and HTTP parsing stay in applications/tools."""
from __future__ import annotations

import hashlib
import json
import math

from .myrmex_errors import ValidationError

TICKS_PER_SECOND = 30


def integer(value, name, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValidationError(f"Invalid {name}", context={"field": name})
    return value


def choice(value, name, allowed):
    if value not in allowed:
        raise ValidationError(f"Invalid {name}", context={"field": name})
    return value


def finite(value, name, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValidationError(f"Invalid {name}", context={"field": name})
    return float(value)


def canonical(value) -> bytes:
    """One byte form per value, for digests of saves and replay logs."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(value) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()
