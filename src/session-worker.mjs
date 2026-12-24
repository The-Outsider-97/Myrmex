// One authoritative world per process. JSON lines in, JSON lines out. Spoken to only by app/sessions.py.
import { createInterface } from "node:readline";
import { createSimulation } from "./headless.mjs";

const MAX_LINE = 4 * 1024 * 1024;
let sim = null;
const need = () => {
  if (!sim) throw new RangeError("No world");
  return sim;
};
const operations = {
  reset({ scenario, seed, antCap = 250, options }) {
    sim = createSimulation("duel", 1);
    if (!Number.isInteger(antCap) || antCap < 10 || antCap > 1000)
      throw new RangeError("Invalid cap");
    sim = createSimulation(scenario, seed, options);
    sim.setCap(antCap);
    return sim.observe();
  },
  advance: ({ ticks }) => need().advance(ticks),
  observe: () => need().observe(),
  observation: ({ colony }) => need().colonyObservation(colony),
  directive({ colony, directive }) {
    need().setDirective(colony, directive);
    return true;
  },
  paint({ tool, x, y, radius, colony }) {
    need().paint(tool, x, y, radius, colony);
    return true;
  },
  rain() {
    need().rain();
    return true;
  },
  decay({ value }) {
    if (!(value >= 0.98 && value <= 0.9995)) throw new RangeError("Invalid decay");
    need().setDecay(value);
    return true;
  },
  feeder({ id, grade, limit }) {
    if (![0, 1, 2].includes(grade) || !Number.isInteger(limit) || limit < 1 || limit > 8)
      throw new RangeError("Invalid feeder");
    need().setFeeder(id, grade, limit);
    return true;
  },
  view: ({ viewpoint = null }) => need().view(viewpoint),
  checkpoint: () => need().checkpoint(),
  restore({ data }) {
    const next = createSimulation("solo", 1);
    next.restore(data);
    sim = next;
    return sim.observe();
  },
  hash: () => need().stateHash(),
  ledgers: () => need().ledgers(),
};

createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", (line) => {
  let id = null;
  try {
    if (line.length > MAX_LINE) throw new RangeError("Request too large");
    const request = JSON.parse(line);
    id = request.id;
    if (!Object.hasOwn(operations, request.op)) throw new RangeError("Unknown operation");
    const result = operations[request.op](request.args ?? {});
    process.stdout.write(JSON.stringify({ id, ok: true, result }) + "\n");
  } catch (error) {
    process.stdout.write(JSON.stringify({ id, ok: false, error: String(error.message) }) + "\n");
  }
});
