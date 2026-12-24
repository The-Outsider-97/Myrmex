# Myrmex

Myrmex is a browser-based ant colony simulation. Watch Azure and Coral compete for food, reshape their terrain while the simulation runs or compare nectar preferences in Feeder Lab. The same simulation drives the browser, portable HTML export and headless experiments.

## Start in PowerShell

Use Python 3.10 or later. These commands create an isolated environment without changing the execution policy.

```powershell
git clone https://github.com/The-Outsider-97/Myrmex.git
cd Myrmex
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m app --check
.\.venv\Scripts\python.exe -m app
```

The launcher opens [the local game](http://127.0.0.1:8772/). Press Ctrl+C to stop it. Add `--no-browser` to print the URL without opening a tab, or `--port 0` to select an available port. Restart after editing the sources.

## Make a portable copy

```powershell
.\.venv\Scripts\python.exe -m app --export dist\MYRMEX.html
Start-Process .\dist\MYRMEX.html
```

Choose a fresh filename for each export. Export uses only Python's standard library. The resulting file works offline. High scores are saved on reset or new round in browser storage when available. Server mode also maintains a local top ten in `~/.myrmex/scores.sqlite3`. Scores are combined deliveries across the colonies. These are local play records and are client-reported.

## Play

Select a map and click **New round**. **Round setup** picks each colony's ant type, the victory goal, the map size, rain and heat, a predator, nest growth or the earlier "classic" rules. Repeat the seed and settings for the same unattended simulation. Shuffle picks a new seed. A competitive round pauses at 150 deliveries or when only one colony remains. Continue for free play.

| Map | Experiment |
| --- | --- |
| Shared meadow | Place a wall across a trail and observe how foragers respond. |
| Narrow pass | Compare local clashes and food delivery under restricted access. |
| Solo colony | Inspect individual energy, nursing and brood survival. |
| Feeder lab | Set different nectar grades and feeding capacities, swap rewards and save CSV measurements. |

Use Space to pause or continue, period to step, brackets to change speed, R to reset and C for rain. The colony selector targets Spawn and Trail. Terrain and food are shared. Inspect tracks a worker and its remaining route. Open the field notes for research links and model assumptions.

## Run inside SLAI

If the repository is checked out at `SLAI/applications/Myrmex`, run these commands from the SLAI root with the chosen Python environment.

```powershell
python -m pip install -r .\applications\Myrmex\requirements.txt
python -m applications.Myrmex --check
python -m applications.Myrmex
```

Inside SLAI, sessions use the Spatial and Optimization agents; `--standalone` invokes no agent. See [architecture and integration](docs/ARCHITECTURE.md).

## Reproduce a simulation

Node.js 22 or later runs the optional headless interface and simulation tests. No npm installation is required. This command advances Shared Meadow exactly 2,888 ticks and prints one JSON observation.

```powershell
node src/headless.mjs duel 975 2888
```

## Verification

Run from the Myrmex checkout.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests_py -v
node --test tests/simulation.test.mjs tests/engine.test.mjs tests/rounds.test.mjs
.\.venv\Scripts\python.exe -m pip install playwright
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe tests/browser.py
```

Only the browser test requires Playwright. Set `CHROMIUM_PATH` to use an existing compatible Chromium executable. See [research and limitations](docs/RESEARCH.md) and [MIT licence](LICENSE).

## Play inside SLAI

From the SLAI root, with SLAI's Python environment and Node.js 18 or newer:

```powershell
.\venv\Scripts\python.exe -m applications.Myrmex --check
.\venv\Scripts\python.exe -m applications.Myrmex
```

The page adds a *SLAI session* panel: SLAI advice, you against SLAI, or SLAI against SLAI, with replay, save and load. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Tests: `python -m unittest discover -s tests_py -v` and `node --test tests/simulation.test.mjs tests/engine.test.mjs tests/rounds.test.mjs`.
