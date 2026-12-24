/** Run trusted repository sources without a browser. Inputs are data only. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const parts = JSON.parse(read("configs/bundle.json")).simulation;
const source = parts.map(read).join("\n");
const instantiate = new Function(
  '"use strict";\n' +
    source +
    "\nreturn {resetWorld,tickSim,applyBrush,rain,observe,setBrush," +
    "setDirective,colonyObservation,checkpoint,restore,stateHash,view," +
    "setCap:(n)=>{antCap=n},setDecay:(n)=>{pheromoneDecay=n}," +
    "setFeeder:(i,g,l)=>{if(!sources[i])throw new RangeError('No feeder');" +
    "sources[i].grade=g;sources[i].limit=l}," +
    "ledgers:()=>colonies.map((c)=>({...c.ledger,sugar:c.sugar,protein:c.protein," +
    "startSugar:c.startSugar,startProtein:c.startProtein," +
    "inTransit:ants.filter((a)=>a.c===c&&a.carrying).length}))};",
);

export function createSimulation(scenario = "duel", seed = 975, options) {
  if (!["duel", "pass", "lab", "solo", "drought"].includes(scenario))
    throw new RangeError("Unknown scenario");
  if (!Number.isInteger(seed) || seed < 1 || seed > 2147483646)
    throw new RangeError("Invalid seed");
  const sim = instantiate();
  sim.resetWorld(seed, scenario, options);
  return Object.freeze({
    observe: sim.observe,
    advance(steps = 1) {
      if (!Number.isSafeInteger(steps) || steps < 0 || steps > 100000)
        throw new RangeError("Invalid ticks");
      while (steps--) sim.tickSim();
      return sim.observe();
    },
    paint(tool, x, y, radius = 4, colony = 0) {
      sim.setBrush(tool, x, y, radius, colony);
      sim.applyBrush(x, y);
    },
    rain: sim.rain,
    setDirective: sim.setDirective,
    colonyObservation: sim.colonyObservation,
    checkpoint: sim.checkpoint,
    restore: sim.restore,
    stateHash: sim.stateHash,
    view: sim.view,
    ledgers: sim.ledgers,
    setCap: sim.setCap,
    setDecay: sim.setDecay,
    setFeeder: sim.setFeeder,
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [scenario = "duel", seed = "975", ticks = "900"] =
    process.argv.slice(2);
  const sim = createSimulation(scenario, Number(seed));
  console.log(JSON.stringify(sim.advance(Number(ticks))));
}
