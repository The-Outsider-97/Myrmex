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
    "\nreturn {resetWorld,tickSim,applyBrush,rain,observe,setBrush};",
);

export function createSimulation(scenario = "duel", seed = 975) {
  if (!["duel", "pass", "lab", "solo"].includes(scenario))
    throw new RangeError("Unknown scenario");
  if (!Number.isInteger(seed) || seed < 1 || seed > 2147483646)
    throw new RangeError("Invalid seed");
  const sim = instantiate();
  sim.resetWorld(seed, scenario);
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
