const counted = [];
function tickSim() {
  tick++;
  if (tick % 30 === 0)
    for (const c of colonies) {
      develop(c);
      fadeMemories(c);
      recruit(c);
    }
  events = events.filter((e) => e.end > tick);
  if (tick % 3 === 0) encounters();
  for (const j of counted) crowd[j] = 0;
  counted.length = 0;
  for (const a of ants) {
    const j = idx(a.x >> 2, a.y >> 2);
    if (!crowd[j]++) counted.push(j);
  }
  // Update all ants
  for (let i = 0; i < ants.length; i++)
    updateAnt(ants[tick % 2 ? i : ants.length - 1 - i]);
  if (tick % 30 === 0) sampleLab();
  if (!result && map === "drought" && tick % 30 === 0) {
    if (!population(colonies[0])) result = "The colony collapsed";
    else if (tick >= 9000) result = "The colony survived the drought";
  }
  if (!result && colonies.length === 2) {
    const leaders = colonies.filter((c) => c.delivered >= 150);
    if (leaders.length)
      result = leaders.length === 2 ? "Draw" : names[leaders[0].id] + " won";
    else if (tick % 30 === 0) {
      const alive = colonies.filter((c) => population(c));
      if (alive.length < 2)
        result = alive.length
          ? names[alive[0].id] + " survives"
          : "Both colonies lost";
    }
  }

  // Decay pheromones every other tick
  if (tick % 2 === 0) {
    const decay = pheromoneDecay;
    const lureDecay = 0.985;
    for (let k = marked.length - 1; k >= 0; k--) {
      const i = marked[k];
      homeField[i] *= decay;
      foodField[i] *= decay;
      otherTrail[i] *= decay;
      lureField[i] *= lureDecay;
      if (homeField[i] + foodField[i] + otherTrail[i] + lureField[i] < 0.002) {
        homeField[i] =
          foodField[i] =
          otherTrail[i] =
          lureField[i] =
          active[i] =
            0;
        marked[k] = marked[marked.length - 1];
        marked.pop();
      }
    }
  }
}

function resetWorld(seed, scenario) {
  map = scenario;
  state = Math.max(1, Math.min(2147483646, Math.floor(Number(seed) || 1)));

  active.fill(0);
  marked.length = 0;
  roundSeed = state;
  setupLab();
  selected = null;
  events = [];
  contacts = 0;
  result = "";
  for (const f of [
    rich,
    rough,
    homeField,
    ...fields,
    foodGrid,
    wallGrid,
    lureField,
  ])
    f.fill(0);
  ants = [];
  stored = 0;
  tick = 0;
  side = 0;
  colonies = (map === "solo" || map === "drought" ? [480] : [288, 672]).map((x, id) => ({
    x,
    y: 300,
    id,
    trail: fields[id],
    sugar: 15,
    protein: 3,
    delivered: 0,
    brood: [],
    denied: 0,
    rejected: 0,
    aged: 0,
    failed: 0,
    shares: 0,
    born: 0,
    losses: 0,
    retreats: 0,
    ...agencyFields(),
  }));
  // Survival scenario: lean reserves and finite supplies.
  if (map === "drought") for (const c of colonies) c.sugar = c.startSugar = 8;
  for (const c of colonies) {
    for (let j = 0; j < Math.min(36, antCap); j++) {
      const a = spawnAntAt(c.x, c.y, c);
      a.angle = (j * Math.PI) / 18;
      a.x += Math.cos(a.angle) * 12;
      a.y += Math.sin(a.angle) * 12;
    }
  }
  function patch(cx, cy, r, type, amount) {
    for (let y = cy - r; y < cy + r; y++)
      for (let x = cx - r; x < cx + r; x++) {
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
        const i = idx(x, y);
        foodGrid[i] = amount;
        rich[i] = type;
      }
  }
  if (map === "lab") {
    for (const x of [48, 192]) patch(x, 75, 4, 2, 3);
    // Matched weak guide trails from the nests to both sites.
    for (const c of colonies)
      for (const f of sources)
        for (let k = 0; k <= 200; k++) {
          const j = idx(
            (c.x + ((480 - c.x) * k) / 200) >> 2,
            (c.y + ((f.y - c.y) * k) / 200) >> 2,
          );
          c.trail[j] = 0.5;
        }
  } else if (map === "drought") {
    for (const [x, y, type, amount] of [
      [78, 75, 1, 2],
      [162, 75, 2, 1],
      [30, 30, 1, 3],
      [210, 120, 1, 3],
      [200, 25, 2, 2],
    ])
      patch(x, y, 3, type, amount);
  } else {
    for (const x of [40, 200]) {
      patch(x, 48, map === "pass" ? 2 : 3, 0, 2);
      patch(x, 102, 3, 2, 1);
    }
    if (map === "solo") {
      patch(92, 75, 5, 1, 3);
      patch(148, 75, 5, 2, 3);
    } else {
      if (map === "pass") {
        for (let y = 68; y < 82; y++) {
          const j = idx(y % 2 ? 119 : 120, y);
          foodGrid[j] = 20;
          rich[j] = 1;
        }
      } else patch(120, 75, 4, 1, 9);
      patch(120, 31, 5, 2, 3);
      patch(120, 119, 5, 0, 3);
      if (map === "pass") {
        for (let y = 0; y < 150; y++)
          if (Math.abs(y - 75) > 7)
            for (const x of [100, 101, 138, 139]) wallGrid[idx(x, y)] = 1;
        for (let x = 100; x < 140; x++)
          for (let y = 73; y < 77; y++)
            if (!foodGrid[idx(x, y)]) fields[x < 120 ? 0 : 1][idx(x, y)] = 0.5;
      }
    }
  }
  sampleLab();
  for (let i = 0; i < foodGrid.length; i++)
    if (foodField[i] || otherTrail[i]) mark(i);
}

// A detached observation, safe to retain across ticks or serialize as JSON.
function observe() {
  return {
    version: 1,
    scenario: map,
    seed: roundSeed,
    tick,
    contacts,
    result,
    colonies: colonies.map((c) => ({
      id: c.id,
      workers: population(c),
      delivered: c.delivered,
      sugar: c.sugar,
      protein: c.protein,
      brood: c.brood.length,
      born: c.born,
      aged: c.aged,
      starvation: c.losses,
      failedBrood: c.failed,
      transfers: c.shares,
    })),
    feeders: sources.map((f) => ({
      grade: f.grade,
      capacity: f.limit,
      feeding: f.guests.size,
      pickups: [...f.loads],
      blocked: f.blocked,
      declined: f.declined,
    })),
  };
}
