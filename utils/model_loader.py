"""Verification of declared local model artifacts. Myrmex ships none and never deserialises one."""
from __future__ import annotations

import hashlib
import threading
from pathlib import Path

from .myrmex_errors import ModelError

ROOT = Path(__file__).resolve().parents[1]
MAX_BYTES = 2 * 1024**3
SAFE_SUFFIXES = {".onnx", ".safetensors", ".json"}


class ModelLoader:
    def __init__(self, declared, root=ROOT / "models"):
        self.declared, self.root = dict(declared), Path(root).resolve()
        self._lock = threading.Lock()
        self._verified = {}

    def resolve(self, name):
        """The verified path of an approved artifact, hashed once per loader."""
        with self._lock:
            if name in self._verified:
                return self._verified[name]
            entry = self.declared.get(name)
            if not isinstance(entry, dict) or set(entry) != {"path", "sha256", "bytes", "version"}:
                raise ModelError("Model is not approved in configs/myrmex.yaml", context={"model": name})
            path = (self.root / str(entry["path"])).resolve()
            if not path.is_relative_to(self.root) or path.suffix not in SAFE_SUFFIXES:
                raise ModelError("Model location or format is not permitted", context={"model": name})
            if not path.is_file():
                raise ModelError("Model file is missing", context={"model": name})
            size = path.stat().st_size
            if size > MAX_BYTES or size != entry["bytes"]:
                raise ModelError("Model size does not match", context={"model": name})
            sha = hashlib.sha256()
            with path.open("rb") as stream:
                for block in iter(lambda: stream.read(1 << 20), b""):
                    sha.update(block)
            if sha.hexdigest() != entry["sha256"]:
                raise ModelError("Model integrity check failed", context={"model": name})
            self._verified[name] = path
            return path

    def verify_all(self):
        return [self.resolve(name).name for name in self.declared]

    def release(self):
        with self._lock:
            self._verified.clear()
