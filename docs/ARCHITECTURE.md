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

Scenarios are `duel`, `pass`, `solo` and `lab`. Seed range is 1 through 2147483646. A single advance accepts zero through 100000 ticks. Paint uses canvas pixels, radius in cells (1–14) and zero-based colony index. The headless tools are food, nectar, protein, wall, rough, erase, remove, wipe, trail, lure, spawn and smite. Inspect belongs to the browser. The terrain brush may affect both colonies.

`observe()` returns detached version 1 JSON data with tick, scenario, seed, contacts, first result, colony metrics and feeder occupancy. It is an observation, insufficient for restoring a complete simulation. Each session owns its random state, workers and grids.

## Local HTTP contract

- GET `/` serves the assembled page.
- GET `/api/leaderboard` returns the ten highest scores. POST accepts integer score, ants and tick. The score must be positive. Ties prefer earlier submissions. The server supplies the timestamp and returns ok and rank, with null for an unplaced score.
- POST `/api/analyze` accepts `{"stats":{"ants":30,"stored":15,"tick":900}}`. It reports delivered loads per worker and a descriptive verdict. This legacy summary cannot diagnose starvation. The simulation tracks energy separately.

The loopback server is intended for local use. It has no authentication or authoritative score verification. No telemetry leaves the machine.

## SLAI integration boundary

The package entry point uses relative imports when nested. It does not patch sys.path, discover agents or start background services on import. The independent session interface lets a future SLAI worker observe, advance and apply bounded actions. Keep authorization, task routing, audit logging, lifecycle and model execution in existing SLAI services. Keep browser rendering outside the worker. Before enabling agent control, verify the host's current application and communication contracts and compare seeded outcomes with the standalone runner.
