function unload(a) {
  const c = a.c;
  let sugar = a.sugarLoad;
  const gain = [0.45, 0, 2][a.quality] * SPECIES[c.species].protein;
  c.protein += gain;
  c.ledger.proteinStored += gain;
  c.ledger.delivered++;
  // Exchange with one nearby nestmate, bounded by the recipient's capacity.
  let recipient;
  for (const b of ants)
    if (
      b.c === c &&
      b !== a &&
      inside(b) &&
      b.fuel < 0.6 &&
      (!recipient || b.fuel < recipient.fuel)
    )
      recipient = b;
  if (recipient && sugar > 0) {
    const gift = Math.min(sugar, 0.72 - recipient.fuel);
    recipient.fuel += gift;
    sugar -= gift;
    c.shares++;
    c.ledger.sugarShared += gift;
  }
  c.sugar += sugar;
  c.ledger.sugarStored += sugar;
  feed(a);
  a.wait = 10 + Math.round(45 * Math.min(1, c.sugar / (population(c) * 2 + 1)));
  a.homing = false;
  a.outbound = 0;
  a.search = 0;
}
function develop(c) {
  const type = SPECIES[c.species];
  const workers = ants.filter((a) => a.c === c);
  const residents = [];
  for (const a of workers) {
    a.age++;
    if (inside(a)) {
      residents.push(a);
      if (!a.carrying) feed(a);
    }
  }
  // Young workers tend brood first. Older nest residents can fill vacancies.
  residents.sort((a, b) => a.age - b.age || Number(b.nurse) - Number(a.nurse));
  let slots = Math.min(
    Math.max(0, workers.length - 1),
    Math.ceil(c.brood.length / 2) + (workers.length >= 6 ? 1 : 0),
  );
  for (const a of workers) if (!inside(a)) a.nurse = false;
  for (const a of residents) {
    const was = a.nurse;
    a.nurse =
      slots > 0 && !a.carrying && !a.fight && !a.retreat && a.fuel > 0.1;
    if (a.nurse) {
      slots--;
      a.assist = 0;
      a.wait = 0;
    } else if (was) {
      a.angle = Math.atan2(a.y - c.y, a.x - c.x);
      a.detour = 0;
    }
  }
  const nurses = residents.filter((a) => a.nurse).length;
  for (const a of workers) {
    a.fuel = Math.max(
      0,
      a.fuel - (a.nurse || a.wait ? 0.003 : a.carrying ? 0.009 : 0.006) * type.upkeep,
    );
    a.empty = a.fuel === 0 ? a.empty + 1 : 0;
    if (a.empty >= 12 || a.age >= a.lifetime) {
      retire(a);
      if (selected === a) selected = null;
      ants.splice(ants.indexOf(a), 1);
      if (a.empty >= 12) c.losses++;
      else c.aged++;
    }
  }
  const n = population(c);
  c.ledger.sugarUpkeep += Math.min(c.sugar, 0.025);
  c.sugar = Math.max(0, c.sugar - 0.025);
  if (
    tick % 180 === 0 &&
    n >= 2 &&
    c.sugar >= 2 &&
    n + c.brood.length < antCap &&
    c.brood.length < Math.ceil(n / 2) + 6 * c.level
  ) {
    c.sugar -= 1;
    c.ledger.sugarQueen += 1;
    c.brood.push({ age: 0, missed: 0 });
  }
  let care = nurses * 2;
  for (const egg of c.brood) {
    if (egg.age < 6) {
      if (n) egg.age++;
      else egg.missed++;
    } else if (egg.age < 18) {
      if (care > 0 && c.protein >= type.brood / 6 && c.sugar >= 1 / 12) {
        care--;
        c.protein -= type.brood / 6;
        c.sugar -= 1 / 12;
        c.ledger.proteinBrood += type.brood / 6;
        c.ledger.sugarBrood += 1 / 12;
        egg.age++;
        egg.missed = 0;
      } else egg.missed++;
    } else if (egg.age < 26) egg.age++;
    if (egg.missed >= 16) {
      egg.done = true;
      c.failed++;
    }
    if (egg.age === 26 && !n) egg.done = true;
    if (egg.age === 26 && n && c.sugar >= 0.5) {
      const child = spawnAntAt(
        c.x + random() * 14 - 7,
        c.y + random() * 14 - 7,
        c,
      );
      if (child) {
        child.age = 0;
        child.fuel = 0.5;
        child.nurse = true;
        c.sugar -= 0.5;
        c.ledger.sugarBirth += 0.5;
        egg.done = true;
        c.born++;
      }
    }
  }
  c.brood = c.brood.filter((e) => !e.done);
}
