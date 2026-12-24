// Each food tile has one feeding position. Experimental feeders share a pool of positions.
let owner = new Array(foodGrid.length).fill(null),
  station = new Uint8Array(foodGrid.length);
function resizeSites(n) {
  owner = new Array(n).fill(null);
  station = new Uint8Array(n);
}
let sources = [],
  history = [],
  roundSeed;
const levels = ["Dilute", "Medium", "Rich"],
  reward = [0.6, 1.4, 2.4];
function setupLab() {
  owner.fill(null);
  station.fill(0);
  history = [];
  sources =
    map === "lab"
      ? [176, 424].map((y, id) => ({
          id,
          y,
          name: id ? "South" : "North",
          limit: id ? 5 : 1,
          grade: 1,
          guests: new Set(),
          loads: [0, 0],
          blocked: 0,
          declined: 0,
        }))
      : [];

  for (const f of sources) {
    for (let y = f.y / 4 - 5; y < f.y / 4 + 5; y++)
      for (let x = 115; x < 125; x++) {
        if (Math.hypot(x + 0.5 - 120, y + 0.5 - f.y / 4) <= 5)
          station[idx(x, y)] = f.id + 1;
      }
  }
}
function release(a) {
  if (!a.meal) return;
  const { tile, f } = a.meal;
  if (f) f.guests.delete(a);
  else if (owner[tile] === a) owner[tile] = null;
  a.meal = null;
}
function leaveSite(a, tile) {
  a.avoid = 48;
  a.lastSite = station[tile];
  a.failedX = a.x;
  a.failedY = a.y;
  a.angle += (random() - 0.5) * Math.PI * 1.6;
  a.route = [];
  a.search = 0;
}
function avoidSite(a, j) {
  return (
    a.avoid > 0 &&
    (a.lastSite
      ? station[j] === a.lastSite
      : Math.hypot(
          (j % GRID_W) * 4 + 2 - a.failedX,
          Math.floor(j / GRID_W) * 4 + 2 - a.failedY,
        ) < 10)
  );
}
function neighbors(a, tile, f) {
  let n = 0;
  if (f) {
    for (const b of f.guests) if (b.c === a.c) n++;
    return n;
  }
  const x = tile % GRID_W,
    y = Math.floor(tile / GRID_W);
  for (let v = Math.max(0, y - 1); v <= Math.min(GRID_H - 1, y + 1); v++)
    for (let u = Math.max(0, x - 1); u <= Math.min(GRID_W - 1, x + 1); u++)
      if (owner[idx(u, v)]?.c === a.c) n++;
  return n;
}
function evaluateOffer(a, grade, others) {
  const value = reward[grade],
    delta = value - (a.expected ?? value);
  return Math.max(
    0.18,
    Math.min(
      0.99,
      0.88 +
        0.055 * (value - 1.4) +
        0.27 * delta -
        0.1 * others +
        (a.fuel < 0.25 ? 0.18 : 0),
    ),
  );
}
function beginMeal(a, tile) {
  const f = sources[station[tile] - 1];
  if (f ? f.guests.size >= f.limit : owner[tile]) {
    if (f) f.blocked++;
    a.c.denied++;
    leaveSite(a, tile);
    return false;
  }
  const kind = f ? 1 : rich[tile],
    others = neighbors(a, tile, f);
  const grade = f ? f.grade : 2;
  if (kind === 1) {
    const chance = evaluateOffer(a, grade, others);
    a.expected = 0.6 * (a.expected ?? reward[grade]) + 0.4 * reward[grade];
    if (random() > chance) {
      if (f) f.declined++;
      a.c.rejected++;
      leaveSite(a, tile);
      return false;
    }
  } else if (others && random() < Math.min(0.4, 0.1 * others)) {
    a.c.rejected++;
    leaveSite(a, tile);
    return false;
  }
  if (f) f.guests.add(a);
  else owner[tile] = a;
  a.meal = {
    tile,
    f,
    kind,
    grade,
    others,
    left: kind === 2 ? 14 : kind === 1 ? 20 : 12,
  };
  a.assist = 0;
  a.search = 0;
  a.route = [];
  a.avoid = 0;
  return true;
}
function finishMeal(a) {
  const { tile, f, kind, grade, others } = a.meal;
  release(a);
  if (!f) {
    if (!foodGrid[tile] || rich[tile] !== kind) return;
    foodGrid[tile]--;
  } else f.loads[a.c.id]++;
  a.sugarLoad = (kind === 1 ? reward[grade] : kind === 0 ? 1 : 0) * SPECIES[a.c.species].sugar;
  a.advertise =
    (kind === 1
      ? [0.21, 0.52, 0.86][grade]
      : kind === 0
        ? 0.4
        : needProtein(a.c)
          ? 0.78
          : 0.17) /
    (1 + 0.48 * others);
  a.quality = kind;
  a.carrying = true;
  a.c.ledger.picked++;
  a.target = 0;
  a.homing = false;
  a.outbound = 0;
  a.path = [[a.x, a.y]];
  a.angle += Math.PI;
  a.stuck = 0;
}
function snapshot() {
  return [
    roundSeed,
    tick,
    tick / 30,
    contacts,
    ...colonies.flatMap((c) => [c.delivered, population(c)]),
    ...sources.flatMap((f) => [
      levels[f.grade],
      f.limit,
      f.guests.size,
      ...f.loads,
      f.blocked,
      f.declined,
    ]),
  ];
}
function sampleLab() {
  if (!sources.length) return;
  history.push(snapshot());
  if (history.length > 3600) history.shift();
}
