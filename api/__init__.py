"""HTTP behaviour shared by the standalone (Flask) and SLAI-hosted (shared server) launchers."""

from contextlib import closing
import sqlite3
import time


def counter(data, field, minimum=0):
    value = data.get(field) if isinstance(data, dict) else None
    if type(value) is not int or not minimum <= value <= 2**53 - 1:
        raise ValueError(f"Invalid {field}")
    return value


def score_entry(data):
    return counter(data, "score", 1), counter(data, "ants"), counter(data, "tick"), time.time()


def leaderboard(path, entry=None):
    """Store ``entry`` if given; return the rank of the new row, or the top ten."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY, "
                   "score INTEGER, ants INTEGER, tick INTEGER, ts REAL)")
        if entry:
            key = db.execute("INSERT INTO scores(score,ants,tick,ts) VALUES(?,?,?,?)", entry).lastrowid
            db.execute("DELETE FROM scores WHERE id NOT IN "
                       "(SELECT id FROM scores ORDER BY score DESC, id LIMIT 10)")
        rows = db.execute("SELECT * FROM scores ORDER BY score DESC, id LIMIT 10").fetchall()
        if entry:
            return next((i for i, row in enumerate(rows, 1) if row["id"] == key), None)
        return [{k: row[k] for k in ("score", "ants", "tick", "ts")} for row in rows]


def analysis(payload):
    stats = payload.get("stats") if isinstance(payload, dict) else None
    ants, stored, tick = (counter(stats, k) for k in ("ants", "stored", "tick"))
    efficiency = stored / ants if ants else 0
    verdict = "Idle" if not ants else "Delivering" if stored else "Searching"
    return {"message": f"{stored} loads across {ants} ants at tick {tick}.",
            "verdict": verdict, "efficiency": round(efficiency, 2)}


def register(app, path):
    from flask import jsonify, request

    @app.route("/api/leaderboard", methods=["GET", "POST"])
    def scores():
        if request.method == "GET":
            return jsonify(leaderboard(path))
        try:
            entry = score_entry(request.get_json(silent=True))
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        return jsonify(ok=True, rank=leaderboard(path, entry))

    @app.post("/api/analyze")
    def analyze():
        try:
            return jsonify(analysis(request.get_json(silent=True)))
        except ValueError as exc:
            return jsonify(error=str(exc)), 400
