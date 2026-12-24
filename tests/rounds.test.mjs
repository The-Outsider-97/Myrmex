import test from "node:test";
import assert from "node:assert/strict";
import { createSimulation } from "../src/headless.mjs";

const everything = {
  species: ["solenopsis", "messor"],
  size: "large",
  weather: true,
  predators: true,
  growth: true,
  victory: { metric: "protein", target: 100000 },
};

test("current rules are pinned for seed 975", () => {
  const sim = createSimulation("duel", 975);
  let end = sim.advance();
  while (!end.result) end = sim.advance();
  assert.deepEqual(
    [end.tick, end.result, end.contacts, end.colonies.map((c) => c.delivered)],
    [2940, "Coral won", 51, [136, 150]],
  );
});

test("round options are validated and a refused round changes nothing", () => {
  for (const bad of [
    { colour: 1 },
    { rules: 3 },
    { species: ["lasius"] },
    { species: ["lasius", "dragon"] },
    { size: "huge" },
    { weather: "yes" },
    { victory: { metric: "gold", target: 5 } },
    { victory: { metric: "ants", target: 39 } },
    { victory: { metric: "loads", target: 1.5 } },
    { victory: { metric: "loads", target: 10, basis: "current" } },
    { rules: 1, predators: true },
  ])
    assert.throws(() => createSimulation("duel", 1, bad), RangeError);
  assert.throws(() => createSimulation("lab", 1, { size: "large" }), RangeError);
  const sim = createSimulation("duel", 5);
  const before = sim.stateHash();
  assert.throws(() => sim.restore({ nonsense: true }));
  assert.equal(sim.stateHash(), before);
});

test("victory: one target, a same-tick draw, extinction, free play", () => {
  const won = createSimulation("duel", 975, { victory: { metric: "loads", target: 20 } });
  let end = won.advance();
  while (!end.result) end = won.advance();
  assert.match(end.result, /(Azure|Coral) won|Draw|Target/);
  assert.ok(end.goal.values.some((v) => v >= 20));
  assert.equal(won.advance(300).result, end.result, "free play keeps the first result");

  const tie = createSimulation("duel", 1, { victory: { metric: "ants", target: 40 } });
  tie.paint("spawn", 288, 300, 4, 0);
  tie.paint("spawn", 672, 300, 4, 1);
  assert.equal(tie.advance().result, "Draw");

  const alone = createSimulation("duel", 1, { victory: { metric: "ants", target: 1000 } });
  for (let y = 240; y <= 360; y += 30)
    for (let x = 600; x <= 744; x += 30) alone.paint("smite", x, y, 14, 0);
  const last = alone.advance(30);
  assert.equal(last.colonies[1].workers, 0);
  assert.equal(last.result, "Azure survives");
});

for (const [name, options] of [
  ["large map, two ant types, weather, predator and growth", everything],
  ["wood ant and black garden ant with weather", { species: ["formica", "lasius"], weather: true, predators: true }],
]) {
  test(`deterministic and restorable: ${name}`, () => {
    const a = createSimulation("duel", 4242, options),
      b = createSimulation("duel", 4242, options);
    a.advance(3000);
    b.advance(1000);
    b.advance(2000);
    assert.equal(a.stateHash(), b.stateHash());
    const saved = JSON.parse(JSON.stringify(a.checkpoint()));
    a.advance(3000);
    const c = createSimulation("solo", 1);
    c.restore(saved);
    c.advance(3000);
    assert.equal(c.stateHash(), a.stateHash());
  });
}

test("natural worker lifespan is scaled by rules and ant type", () => {
  const age = (options) => {
    const sim = createSimulation("solo", 9, options);
    const { body } = sim.checkpoint();
    const { ants } = typeof body === "string" ? JSON.parse(body) : body;
    return ants.reduce((sum, ant) => sum + ant.lifetime, 0) / ants.length;
  };
  const classic = age({ rules: 1 });
  assert.ok(Math.abs(age({}) / classic - 1.2) < 0.001);
  assert.ok(Math.abs(age({ species: ["solenopsis", "lasius"] }) / classic - 0.9) < 0.001);
});
