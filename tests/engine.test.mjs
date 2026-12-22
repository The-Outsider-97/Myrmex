import test from "node:test";
import assert from "node:assert/strict";
import { createSimulation } from "../src/headless.mjs";

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} != ${b}`);

test("food, sugar and protein are conserved through deaths, edits and births", () => {
  for (const scenario of ["duel", "pass", "lab", "solo", "drought"]) {
    const sim = createSimulation(scenario, 4242);
    for (let step = 0; step < 40; step++) {
      sim.advance(150);
      if (step === 20) sim.paint("smite", 300, 300, 14);
      for (const l of sim.ledgers()) {
        assert.equal(l.picked, l.delivered + l.lostCarried + l.inTransit, scenario);
        near(
          l.sugar,
          l.startSugar + l.sugarStored - l.sugarEaten - l.sugarQueen - l.sugarBrood - l.sugarBirth - l.sugarUpkeep,
          scenario + " sugar",
        );
        near(l.protein, l.startProtein + l.proteinStored - l.proteinBrood, scenario + " protein");
      }
    }
  }
});

test("a checkpoint continues identically, including meals, brood and random state", () => {
  for (const scenario of ["duel", "lab", "drought"]) {
    const a = createSimulation(scenario, 77);
    a.advance(1234);
    const saved = JSON.parse(JSON.stringify(a.checkpoint()));
    const b = createSimulation("solo", 1);
    b.restore(saved);
    assert.equal(b.stateHash(), a.stateHash());
    a.advance(1500);
    b.advance(1500);
    assert.equal(b.stateHash(), a.stateHash(), scenario);
    assert.deepEqual(b.observe(), a.observe());
  }
});

test("damaged checkpoints are refused and leave the world unchanged", () => {
  const sim = createSimulation("duel", 9);
  sim.advance(600);
  const good = sim.checkpoint();
  const before = sim.stateHash();
  const tampered = structuredClone(good);
  tampered.body.colonies[0].sugar = 1e9;
  for (const bad of [null, {}, tampered, { body: { ...good.body, version: 9 }, checksum: good.checksum }])
    assert.throws(() => sim.restore(bad), /Damaged checkpoint/);
  assert.equal(sim.stateHash(), before);
});

test("observations reveal only the colony's own discoveries", () => {
  const sim = createSimulation("duel", 975);
  assert.deepEqual(sim.colonyObservation(0).sites, []);
  sim.advance(1800);
  const seen = sim.colonyObservation(0);
  assert.ok(seen.sites.length > 0);
  const text = JSON.stringify(seen);
  for (const secret of ["rng", "foodGrid", "seed"]) assert.ok(!text.includes(secret));
  assert.equal(seen.self.sugar, sim.observe().colonies[0].sugar);
  const hidden = sim.view(0).colonies[1];
  assert.equal(hidden.sugar, undefined);
});

test("directives change recruitment through walking, and invalid ones change nothing", () => {
  const a = createSimulation("solo", 31);
  a.advance(2400);
  const site = a.colonyObservation(0).sites[0];
  const before = a.stateHash();
  const later = a.observe().tick + 600;
  for (const bad of [
    { shares: [{ site: 999, share: 0.5 }], expires: later },
    { shares: [{ site: site.id, share: 1.5 }], expires: later },
    { shares: [{ site: site.id, share: 0.5 }], expires: 1 },
  ])
    assert.throws(() => a.setDirective(0, bad), RangeError);
  assert.equal(a.stateHash(), before);

  const b = createSimulation("solo", 31);
  b.restore(a.checkpoint());
  a.setDirective(0, { shares: [{ site: site.id, share: 1 }], expires: later });
  const workers = a.observe().colonies[0].workers;
  a.advance(300);
  b.advance(300);
  assert.notEqual(a.stateHash(), b.stateHash());
  assert.ok(Math.abs(a.observe().colonies[0].workers - workers) < 10);
});

test("changing feeder capacity during meals keeps reservations consistent", () => {
  const sim = createSimulation("lab", 5);
  sim.advance(600);
  sim.setFeeder(1, 2, 1);
  let last = 99;
  for (let i = 0; i < 60; i++) {
    const busy = sim.advance(1).feeders[1].feeding;
    assert.ok(busy <= Math.max(1, last));
    last = busy;
  }
  assert.ok(last <= 1);
  sim.paint("smite", 480, 424, 14);
  assert.equal(sim.observe().feeders[1].feeding, 0);
});

test("the drought ends with a survival or collapse result", () => {
  const end = createSimulation("drought", 975).advance(9000);
  assert.match(end.result, /survived|collapsed/);
});

test("1000 workers per colony stay bounded", () => {
  const sim = createSimulation("duel", 3);
  sim.setCap(1000);
  for (let i = 0; i < 8; i++) sim.paint("spawn", 288 + i * 60, 300, 14, i % 2);
  sim.advance(900);
  assert.ok(sim.observe().colonies.every((c) => c.workers <= 1000));
  assert.ok(JSON.stringify(sim.checkpoint()).length < 4 * 1024 * 1024);
});
