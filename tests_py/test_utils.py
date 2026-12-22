import hashlib
import tempfile
import unittest
from pathlib import Path

from utils.config_loader import ConfigLoader
from utils.model_loader import ModelLoader
from utils.myrmex_errors import ConfigurationError, ModelError, WorkerError


class UtilityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def test_errors_redact_and_keep_cause(self):
        cause = OSError("boom")
        error = WorkerError("failed in /home/someone/private/world.json token=abc123", cause=cause)
        self.assertEqual((error.status, error.code), (503, "worker"))
        self.assertIs(error.__cause__, cause)
        self.assertNotIn("someone", error.message)
        self.assertNotIn("abc123", error.message)
        self.assertTrue(error.to_dict()["details"]["retryable"])

    def test_bad_reload_keeps_last_valid_configuration(self):
        path = self.dir / "c.yaml"
        path.write_text("session:\n  max_sessions: 2\n", encoding="utf-8")
        loader = ConfigLoader(path)
        self.assertEqual(loader.load()["session"]["max_sessions"], 2)
        for text in ("session:\n  max_sesions: 3\n", "session:\n  max_sessions: 99\n",
                     "session:\n  decision_cadence_ticks: 900\n  directive_lifetime_ticks: 60\n", "[", "other: 1\n"):
            path.write_text(text, encoding="utf-8")
            with self.assertRaises(ConfigurationError):
                loader.load(force=True)
            self.assertEqual(loader.load()["session"]["max_sessions"], 2)

    def test_model_loader_refuses_unverified_artifacts(self):
        payload = b"weights"
        (self.dir / "m.onnx").write_bytes(payload)
        good = {"path": "m.onnx", "bytes": len(payload), "version": "1", "sha256": hashlib.sha256(payload).hexdigest()}
        self.assertEqual(ModelLoader({"m": good}, self.dir).verify_all(), ["m.onnx"])
        for bad in ({**good, "sha256": "0" * 64}, {**good, "bytes": 1}, {**good, "path": "../m.onnx"},
                    {**good, "path": "absent.onnx"}, {**good, "path": "m.pkl"}, {"path": "m.onnx"}):
            with self.assertRaises(ModelError):
                ModelLoader({"m": bad}, self.dir).resolve("m")
        with self.assertRaises(ModelError):
            ModelLoader({}, self.dir).resolve("m")


if __name__ == "__main__":
    unittest.main()
