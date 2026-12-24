import test from "node:test";
import assert from "node:assert/strict";
import { createSimulation } from "../src/headless.mjs";

test("seed 975 reproduces the portable game at the first win", () => {
  // The portable game's rules are now "classic" (rules 1); current defaults are pinned in rounds.test.mjs.
  const sim = createSimulation("duel", 975, { rules: 1 });
  assert.equal(sim.advance(2887).result, "");
  const end = sim.advance();
  assert.equal(end.result, "Coral won");
  assert.equal(end.contacts, 54);
  assert.deepEqual(
    end.colonies.map((c) => c.delivered),
    [132, 150],
  );
});
test("isolated sessions, no write-through from observations", () => {
  const a = createSimulation("pass", 6543),
    b = createSimulation("pass", 6543);
  const snap = a.advance(200);
  snap.colonies[0].sugar = -1;
  assert.deepEqual(a.advance(200), b.advance(400));
  a.paint("smite", 288, 300, 14);
  a.rain();
  assert.notDeepEqual(a.observe(), b.observe());
});
test("feeder capacity and finite reserves", () => {
  const sim = createSimulation("lab");
  for (let i = 0; i < 120; i++) {
    const state = sim.advance(30);
    for (const f of state.feeders) assert.ok(f.feeding <= f.capacity);
    for (const c of state.colonies) assert.ok(c.sugar >= 0 && c.protein >= 0);
  }
  assert.ok(sim.observe().feeders.every((f) => f.pickups.every((x) => x > 0)));
});
test("extended solo run accounts for worker births and losses", () => {
  const [c] = createSimulation("solo", 123).advance(18000).colonies;
  assert.ok(c.born > 0 && c.aged > 0 && c.transfers > 0);
  assert.equal(c.workers, 36 + c.born - c.aged - c.starvation);
});
test("reject invalid commands", () => {
  assert.throws(() => createSimulation("invalid"), RangeError);
  const sim = createSimulation("solo");
  assert.throws(() => sim.advance(-1), RangeError);
  assert.throws(() => sim.paint("food", 1, 1, 1, 1), RangeError);
});
