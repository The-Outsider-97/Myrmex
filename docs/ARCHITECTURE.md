# Myrmex architecture

| Path | Responsibility |
| --- | --- |
| app/ | Local launcher, Flask application factory, HTML shell, theme and offline assembly |
| api/ | Local HTTP endpoints and SQLite score persistence |
| configs/bundle.json | Ordered source list used by Python and Node |
| core/ | World state, seeded random sequence, movement, collisions, fixed ticks and terrain mutations |
| domain/ | Brood development, worker metabolism, nutrition, feeding reservations and lab sampling |
| src/client/ | Browser input, canvas rendering, playback, local scores and CSV export |
| src/headless.mjs | Isolated simulation sessions and a command-line runner |
| tests_py/ and tests/ | Python, headless simulation and browser checks |

## Execution

The manifest orders plain JavaScript files that share a private lexical scope. Python wraps them in one closure with the client. Node instantiates just the trusted simulation sources in a new scope per session. Never add untrusted code or external URLs to the manifest. No bundler, network import or second implementation of the physics is needed. The world is 960 by 600 pixels with four-pixel cells.

One simulated second is 30 ticks. The browser caps per-frame work and accumulated time after slow frames. Headless advance always runs the requested ticks, including free play beyond the first victory. For comparisons use the same runtime, map, seed, parameters, tick count and interventions. Wall-clock time and rendering rate are unsuitable as experimental controls.

## Headless interface

```js
import { createSimulation } from "./src/headless.mjs";
const experiment = createSimulation("solo", 975);
const before = experiment.advance(300);
experiment.paint("nectar", 600, 300, 4, 0);
experiment.rain();
const after = experiment.advance(300);
console.log({ before, after });
```

Scenarios are `duel`, `pass`, `solo`, `lab` and `drought`. Seed range is 1 through 2147483646. A single advance accepts zero through 100000 ticks. Paint uses canvas pixels, radius in cells (1–14) and zero-based colony index. The headless tools are food, nectar, protein, wall, rough, erase, remove, wipe, trail, lure, spawn and smite. Inspect belongs to the browser. The terrain brush may affect both colonies.

`observe()` returns detached version 1 JSON data with tick, scenario, seed, contacts, first result, colony metrics and feeder occupancy. It is an observation, insufficient for restoring a complete simulation. Each session owns its random state, workers and grids.

## Round options and rules versions

`createSimulation(scenario, seed, options)` accepts the options below; unknown keys are rejected (`core/species.js`).

| Option | Values |
| --- | --- |
| `rules` | 2 (default) or 1, which reproduces the earlier game exactly |
| `species` | two of `lasius`, `solenopsis`, `messor`, `formica` |
| `brain` | 1 or 2 per colony: earlier or current ant behaviour |
| `victory` | `{metric: ants\|loads\|sugar\|protein, target, basis: current\|total}` |
| `size` | `standard` or `large` (1440 by 900; not Feeder Lab) |
| `weather`, `predators`, `growth` | booleans, default false |

Living workers are always counted as current, loads always as a total. Sugar and protein default to the total collected. Two colonies reaching the target on one tick is a draw. A colony that dies out ends a two-colony round; free play continues after any result.

## Local HTTP contract

- GET `/` serves the assembled page.
- GET `/api/leaderboard` returns the ten highest scores. POST accepts integer score, ants and tick. The score must be positive. Ties prefer earlier submissions. The server supplies the timestamp and returns ok and rank, with null for an unplaced score.
- POST `/api/analyze` accepts `{"stats":{"ants":30,"stored":15,"tick":900}}`. It reports delivered loads per worker and a descriptive verdict. This legacy summary cannot diagnose starvation. The simulation tracks energy separately.

The loopback server is intended for local use. It has no authentication or authoritative score verification. No telemetry leaves the machine.

## SLAI-hosted sessions

`python -m applications.Myrmex` (from the SLAI root) serves the same client through `applications/tools/server` and adds controlled sessions. `--standalone` forces independent play; `python -m app` from this folder is always standalone.

| Path | Responsibility |
| --- | --- |
| src/session-worker.mjs | One authoritative world per session, JSON lines over pipes |
| app/sessions.py | Clock, command checks, replay log, save, load, recovery |
| app/controllers.py | Spatial and Optimization agents (and Governance when required) |
| app/hosted.py | Routes on the shared loopback server |
| core/agency.js | Colony knowledge, directives, resource ledger, checkpoints, views |
| configs/myrmex.yaml | Cadence, deadlines, limits, governance |

The browser draws server views and never ticks a session world itself.

### What a controller sees and does

A controller receives its own colony's counts, the sites its workers have delivered from, the walked routes and its own recent clashes. A directive is a list of shares of idle workers per remembered site, with an expiry. Recruited workers get the remembered route and walk it. Controllers cannot move workers, add food or change physics.

In *you vs SLAI* the view hides rival stores and anything away from your nest, workers and remembered sites, and you get one order per decision cadence. In *advisory* mode you see everything, may use the sandbox tools, and nothing is applied until you press Apply. *SLAI vs SLAI* is shown in full to the spectator.

A command carries session, episode, colony, observation tick, action ID and expiry. A stale, duplicate, foreign or illegal command is rejected without changing the world. A late, failed or refused decision means hold: no replacement is computed. At high speeds some decisions expire; the counters show it. SLAI's `SharedMemory` is process-wide, so two colonies have separate agent instances but share that object; decisions use only the request passed to them.

Replay re-runs the recorded commands at their ticks in a new process and compares a state hash, with no agent call. Save files hold a checkpoint plus that log under a SHA-256 checksum. Saves are version 2 and carry the round options; version 1 saves load and replay under rules 1. The checksum detects damage, not deliberate forgery.

### Governance

`governance: "required"` in `configs/myrmex.yaml` sends each SLAI directive to the Governance Agent. The agent needs `SLAI_GOVERNANCE_IDENTITY_KEY` (32 bytes or more) to start. As SLAI is configured today it then returns BLOCK for Myrmex, because Myrmex sends no signed identity token and the `myrmex.colony_directive` capability is not registered. The directive is rejected and the world is unchanged. An allowed, governed path has not been built.

## Troubleshooting

| Message | Cause and action |
| --- | --- |
| `NOT READY <agent>: ...` from `--check` | The interpreter lacks that agent's dependencies. Use SLAI's `venv`. |
| Node.js ... is required | Install Node.js 18 or newer and put it on PATH. |
| The simulation failed; recover | The worker process ended. Recover returns to the last automatic checkpoint (every 600 ticks). |
| decisions dropped | Decisions arrived after their deadline. Lower the speed or raise `decision_deadline_ticks`. |
| This page needs the link | Open the URL with the token that the launcher printed. |
