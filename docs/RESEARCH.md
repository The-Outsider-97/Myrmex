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
