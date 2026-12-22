import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from app import create_app
from app.resources import ROOT, build_page


class ApplicationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.db = self.directory / "scores.sqlite3"
        self.app = create_app(self.db)
        self.client = self.app.test_client()

    def test_bundle_and_export(self):
        page = build_page()
        self.assertIn("function tickSim()", page)
        self.assertIn("Feeder lab", page)
        self.assertEqual(self.client.get("/").text, page)
        output = self.directory / "portable.html"
        subprocess.run([sys.executable, "-m", "app", "--export", str(output)], cwd=ROOT, check=True)
        self.assertEqual(output.read_text(encoding="utf-8"), page)
        self.assertFalse(self.db.exists())

    def test_score_persistence(self):
        def submit(n):
            with self.app.test_client() as client:
                return client.post("/api/leaderboard", json=dict(score=n, ants=30, tick=100)).status_code
        with ThreadPoolExecutor(4) as pool:
            self.assertEqual(list(pool.map(submit, range(1, 21))), [200] * 20)
        rows = create_app(self.db).test_client().get("/api/leaderboard").json
        self.assertEqual([r["score"] for r in rows], list(range(20, 10, -1)))

    def test_invalid_requests(self):
        for value in (False, [], -1, 2**60, 1.5, "1"):
            payload = dict(score=value, ants=20, tick=30)
            self.assertEqual(self.client.post("/api/leaderboard", json=payload).status_code, 400)
        for payload in ([], {}, {"stats": None}):
            self.assertEqual(self.client.post("/api/analyze", json=payload).status_code, 400)

    def test_analysis(self):
        for ants, stored, expected in [(0, 0, 0), (12, 30, 2.5)]:
            data = self.client.post("/api/analyze", json={
                "stats": dict(ants=ants, stored=stored, tick=120)
            }).json
            self.assertEqual(data["efficiency"], expected)
