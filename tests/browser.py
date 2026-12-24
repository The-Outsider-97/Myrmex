"""Run from the checkout with python tests/browser.py after installing Playwright."""
import csv
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import create_app


def play(browser, url):
    errors = []
    page = browser.new_page()
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)
    page.wait_for_function("Number(document.querySelector('#s-tick').textContent)>0")
    for mode in ("solo", "pass", "duel", "lab"):
        page.select_option("#arena", mode)
        page.click("#new")
        page.click("#btn-pause")
        assert page.is_visible("#right") == (mode != "solo")
        before = int(page.inner_text("#s-tick"))
        page.click("#step")
        assert int(page.inner_text("#s-tick")) == before + 1
    page.select_option("#grade0", "2")
    page.select_option("#grade1", "0")
    page.click("#swap")
    assert page.input_value("#grade0") == "0"
    page.click("#rates button:last-child")
    page.click("#btn-pause")
    page.wait_for_function("Number(document.querySelector('#s-stored').textContent)>0")
    page.click("#btn-pause")
    with page.expect_download() as download:
        page.click("#export")
    with download.value.path().open(encoding="utf-8") as file:
        data = list(csv.DictReader(file))
    assert data[-1]["tick"] == page.inner_text("#s-tick")
    assert data[-1]["south_grade"] == "Rich"
    if url.startswith("http:"):
        with page.expect_response(lambda r: r.url.endswith("/leaderboard") and r.request.method == "POST") as response:
            page.click("#btn-reset")
        assert response.value.json()["ok"]
    page.click("#setup summary")
    page.select_option("#arena", "duel")
    page.select_option("#species0", "solenopsis")
    page.select_option("#species1", "messor")
    assert "Fire" not in page.inner_text("#about1")
    page.select_option("#size", "large")
    for box in ("#weather", "#predators", "#growth"):
        page.check(box)
    page.select_option("#metric", "protein")
    assert page.input_value("#target") == "300"
    page.fill("#target", "0")
    page.click("#new")
    assert "Round not started" in page.inner_text("#setup-status")
    page.fill("#target", "25")
    page.click("#new")
    assert page.inner_text("#setup-status") == ""
    assert page.evaluate("document.querySelector('#cv').width") == 1440
    assert "First to 25 protein collected" in page.inner_text("#goal")
    assert "Fire ant" in page.inner_text("#left") and "Harvester ant" in page.inner_text("#right")
    page.wait_for_function("document.querySelector('#goal').textContent.match(/won|Draw/)", timeout=90000)
    page.select_option("#metric", "")
    page.check("#classic")
    assert page.is_disabled("#species0")
    page.click("#new")
    assert page.evaluate("document.querySelector('#cv').width") == 960
    page.uncheck("#classic")
    for button in page.locator(".tool").all():
        button.click()
        page.locator("#cv").click(position={"x": 120, "y": 140})
    assert page.locator(".tool").count() == 13
    assert not errors, errors
    page.close()


with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    output = Path(temp) / "game.html"
    subprocess.run([sys.executable, "-m", "app", "--export", str(output)], cwd=ROOT, check=True)
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    play(browser, output.as_uri())
    with make_server("127.0.0.1", 0, create_app(Path(temp) / "test.sqlite3")) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            play(browser, f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()
            thread.join()
    browser.close()
    print("Both browser modes passed")
