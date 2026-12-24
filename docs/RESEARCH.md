# Model evidence and limits

Myrmex is an educational simulation. Model constants are game parameters. No simulated time, food unit or intervention predicts a real colony outcome.

| Mechanism | Evidence | Game interpretation |
| --- | --- | --- |
| Navigation | [Route memory and pheromones](https://pmc.ncbi.nlm.nih.gov/articles/PMC3130237/) | A successful return supplies waypoints. Matching trail cues alter speed and turning. |
| Trail marking | [Crowding on trails](https://pmc.ncbi.nlm.nih.gov/articles/PMC3627113/) | Nearby density reduces recruitment signals. |
| Rival encounters | [Interference competition in Lasius niger](https://agris.fao.org/search/en/providers/123777/records/6748bfc67625988a37204d62) | Nearby workers can assist. Relative local support changes retreat odds. |
| Colony nutrition | [Communal nutrition](https://pubmed.ncbi.nlm.nih.gov/19345104/) and [macronutrient intake](https://doi.org/10.1002/ece3.6520) | Sugar supports workers. Brood needs repeated meals with protein. |
| Remembered sites | [Czaczkes et al. 2015, Composite collective decision-making](https://doi.org/10.1098/rspb.2014.2723) (*L. niger*, individual ants in a T-maze whose feeder was moved): more training visits meant longer persistence at the now empty arm, levelling off near 10 visits | A colony record gains 1 strength per delivery up to 10, fades 3% per simulated second and loses 40% when a follower finds nothing (`core/agency.js`: `SITE_FADE`, `missSite`). The study measured individuals with two locations; a colony-level list, both rates and the time compression are game choices. Tested in `tests/engine.test.mjs` through observations and directives, not against the study's data. |
| Food sharing | [Individual crop loads](https://elifesciences.org/articles/31730) | A returning worker can share with one resident before adding sugar to a common reserve. |
| Task allocation | [Age and behavioural specialisation](https://pubmed.ncbi.nlm.nih.gov/25065838/) | Younger residents get priority for nursing. Older residents can fill vacancies. |
| Resource choice | [Limited feeder access](https://doi.org/10.1371/journal.pone.0044501), [reward contrast](https://doi.org/10.7554/eLife.45450) and [occupied sources](https://pubmed.ncbi.nlm.nih.gov/32093538/) | Availability, recent nectar grades and feeding neighbours influence acceptance and marking. |

Recruitment to a remembered site (up to three idle nest workers per second) has no measured rate behind it. The drought map is a game scenario, not a model of a real drought.

A shared store, abstract queen, fixed nest locations, colony-specific trails and lifespan distributions simplify biology across species. No field calibration is claimed. Feeder Lab records pickups separately from deliveries because a returning worker may fail to reach the nest. CSV retains up to 3,600 one-second samples plus the current tick. Record your edits separately to reproduce an intervention.

## Ant types (rules 2)

Four species are offered. **Every number in `core/species.js` is a game choice**, tuned so that no type dominates the seeded matchup table. The papers motivate the direction of a trait, not its size. Lifespan ratios between species are also game choices.

| Species | Source (DOI) | Finding used | Model | Simplified or left out |
| --- | --- | --- | --- | --- |
| *Lasius niger* | Beckers et al. 1993 (10.1007/BF01201674) | Richer sucrose drew more trail marking. | Default type; existing quality-dependent marking. | Concentrations, pheromone chemistry and its 47 min lifetime are not reproduced. |
| *Solenopsis invicta* | Morrison 2000 (10.1034/j.1600-0706.2000.900204.x); Porter & Tschinkel 1987 (10.1093/ee/16.3.802) | Strong interference competition; rain and soil temperature limit foraging. | Higher fight weight and marking; mild heat penalty. | Stings, venom, worker size classes and multiple queens. |
| *Solenopsis invicta* | Calabi & Porter 1989, *J. Insect Physiol.* 35:643 (DOI not verified) | Worker longevity depends on temperature and size. | Shorter lifetime multiplier. | Temperature does not change lifespan in the game. |
| *Messor barbarus* | Detrain et al. 2000 (10.1007/s000400050009); Bernadou et al. 2016 (10.1242/jeb.141556) | Trails concentrate on seed-rich areas; workers carry heavy items. | More protein per solid load; longer-lasting trails. | Seeds are not a separate resource; no milling or storage chambers; no size polymorphism. |
| *Formica rufa* group | Brütsch et al. 2017 (10.1002/ece3.2834, *F. paralugubris*); route study (10.3758/s13420-023-00615-y) | Formic acid is used in defence; foragers follow individual routes. | Higher fight weight; longer site memory; faint trails. | No acid spray at range, resin, mounds or honeydew farming. Evidence on acid comes from a related species. |

## Other rules-2 mechanisms

| Mechanism | Evidence | Model | Status |
| --- | --- | --- | --- |
| Worker lifespan +20 % | Requested game change, not biology. | Natural lifetime multiplied by 1.2 and the type multiplier. | Game choice. |
| Predator avoidance | Nonacs & Dill 1990 (10.2307/1937596, *Lasius pallitarsis*): foragers trade food quality against mortality risk. | A worker that saw a predator nearby remembers the place for 30 s, weighs headings there less and turns away. | The species studied differs; the radius, duration and weights are game choices. |
| Rain and heat | Porter & Tschinkel 1987: rain reduced *S. invicta* foraging by about 40 %. | Rain washes trails and slows workers to 0.6 outside the nest; heat slows by type. | One species' finding applied to all; timing is a game choice. |
| Predator, aphid patches, water, large map, nest growth | None claimed. | Game features. | Game choices. |
| Longer search and patience for experienced workers | None claimed. | Search time and route persistence rise with completed trips (cap 10). | Game choice; no measured gain (below). |

Not modelled: disease, age-based task change beyond the existing nursing priority (see Mersch et al. 2013, 10.1126/science.1234316, for *Camponotus fellah*), multiple pheromone chemicals and temperature effects on brood. Time is compressed throughout.

## Measurements (2026-12-24, cloud Linux, 2 cores)

**Worker lifespan** (natural deaths only, solo map, 12 seeds, 72,000 ticks, stores kept full, 2,748 deaths): 13,264 ticks (442 s at 1×) before, 16,020 ticks (534 s) after, +20.8 %. The limit itself is scaled by exactly 1.2.

**Ant types** (first to 150 loads, 30 seeds × both sides × duel, pass and lab; 1,080 games). Cells are wins for the first type against the second.

| Pairing | Result |
| --- | --- |
| Black garden vs fire | 98 : 82 |
| Black garden vs harvester | 89 : 91 |
| Black garden vs wood | 91 : 89 |
| Fire vs harvester | 90 : 90 |
| Fire vs wood | 78 : 101 (1 none) |
| Harvester vs wood | 93 : 87 |

Overall win rates: black garden 51.5 %, fire 46.3 %, harvester 50.7 %, wood 51.3 %. Games this short barely exercise lifespan or survival, and large maps and world events were off.

**Earlier vs current ant behaviour** (fresh seeds, not the ones used while tuning):

| Mode | Games | Wins old : new | Food loads old / new | Living workers old / new |
| --- | --- | --- | --- | --- |
| duel | 60 | 32 : 28 | 142.8 / 143.5 | 46.2 / 46.2 |
| pass | 60 | 30 : 30 | 139.1 / 136.4 | 53.1 / 53.1 |
| lab | 60 | 33 : 27 | 143.7 / 141.4 | 52.1 / 52.1 |
| solo (30 per side, 9,000 ticks) | 60 | — | 392.4 / 392.3 | 81.0 / 81.0, all survived |
| drought (same) | 60 | — | 307.3 / 307.5 | 80.6 / 80.9, all survived |

**The current behaviour is not measurably better.** Gains seen on tuning seeds did not repeat. With a predator (solo, 40 seeds), predation fell from 3.65 to 3.15 workers per run (fewer on 22 seeds, more on 12); this is suggestive, not firm.

**Prediction Agent trial** (SLAI vs SLAI, duel, 30 seeds): forecasting each site's deliveries won 14 and lost 16, with 145.6 against 148.1 loads. It was not integrated. Planning and Reasoning agents were not trialled.

**Simulation speed**, ticks per second, median of 5:

| Case | Before | Rules 1 now | Rules 2 now |
| --- | --- | --- | --- |
| duel, 250 cap | 1003 | 825 (−18 %) | 791 (−21 %) |
| duel, 1000 cap | 281 | 277 (−1 %) | 257 (−9 %) |
| pass, 1000 cap | 299 | 284 (−5 %) | 264 (−12 %) |
| lab | 3397 | 2975 (−12 %) | 2611 (−23 %) |
| solo, long | 7693 | 6957 (−10 %) | 6827 (−11 %) |

Repeat runs differ by around 10 %. The slowdown on light maps is real and its cause has not been isolated (making map dimensions constant again did not recover it). Rules 2 also simulates more living ants.
