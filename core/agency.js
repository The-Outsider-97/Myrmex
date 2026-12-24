// Colony knowledge, bounded directives, resource ledger, checkpoints and render views.
// Nothing here draws from the random stream, so unattended rounds match those without a controller.

const MAX_SITES = 8,
  SITE_RADIUS = 34,
  SITE_FADE = 0.97, // per simulated second
  RECRUITS_PER_SECOND = 3;

function newLedger() {
  return {
    picked: 0,
    delivered: 0,
    lostCarried: 0,
    sugarStored: 0,
    sugarShared: 0,
    sugarEaten: 0,
    sugarQueen: 0,
    sugarBrood: 0,
    sugarBirth: 0,
    sugarUpkeep: 0,
    sugarBuild: 0,
    proteinStored: 0,
    proteinBrood: 0,
  };
}
function agencyFields() {
  return {
    sites: [],
    nextSite: 1,
    contacts: [],
    directive: null,
    ledger: newLedger(),
    startSugar: 15,
    startProtein: 3,
  };
}
// A worker that leaves the world takes its load with it.
function retire(a) {
  release(a);
  if (a.carrying) a.c.ledger.lostCarried++;
  a.carrying = false;
}
// Knowledge is only what a returning worker brought home.
function rememberSite(a) {
  const c = a.c,
    origin = a.path[0];
  if (!origin) return;
  const [x, y] = origin;
  let site = c.sites.find(
    (s) => s.kind === a.quality && Math.hypot(s.x - x, s.y - y) < SITE_RADIUS,
  );
  if (!site) {
    if (c.sites.length >= MAX_SITES) {
      let weakest = 0;
      for (let i = 1; i < c.sites.length; i++)
        if (c.sites[i].strength < c.sites[weakest].strength) weakest = i;
      c.sites.splice(weakest, 1);
    }
    site = {
      id: c.nextSite++,
      x,
      y,
      kind: a.quality,
      loads: 0,
      misses: 0,
      strength: 0,
      last: tick,
      route: [],
    };
    c.sites.push(site);
  }
  site.loads++;
  site.strength = Math.min(10, site.strength + 1);
  site.last = tick;
  site.route = a.path.map((p) => [p[0], p[1]]);
  a.target = site.id;
}
function missSite(a) {
  const site = a.target && a.c.sites.find((s) => s.id === a.target);
  if (!site) return;
  site.misses++;
  site.strength *= 0.6;
  a.target = 0;
}
function fadeMemories(c) {
  const fade = SPECIES[c.species].memory ?? SITE_FADE;
  for (const s of c.sites) s.strength *= fade;
  c.sites = c.sites.filter((s) => s.strength >= 0.1);
  c.contacts = c.contacts.filter((e) => tick - e.tick < 600).slice(-12);
  if (c.directive && c.directive.expires <= tick) c.directive = null;
}
const isIdle = (a) =>
  !a.nurse &&
  !a.carrying &&
  !a.meal &&
  !a.homing &&
  !a.retreat &&
  !a.route.length &&
  a.fuel >= 0.22 &&
  inside(a);
// Recruitment hands idle nest residents a remembered route. They still have to walk it.
function recruit(c) {
  const d = c.directive;
  if (!d || tick % 30) return;
  const idle = ants.filter((a) => a.c === c && isIdle(a));
  let budget = Math.min(RECRUITS_PER_SECOND, idle.length);
  let next = 0;
  const wanted = d.shares
    .map((s) => ({
      site: c.sites.find((v) => v.id === s.site),
      want: s.share * idle.length,
    }))
    .filter((w) => w.site && w.site.route.length)
    .sort((a, b) => b.want - a.want || a.site.id - b.site.id);
  for (const w of wanted)
    for (let n = Math.ceil(w.want); n > 0 && budget > 0; n--, budget--) {
      const a = idle[next++];
      a.route = w.site.route.map((p) => [p[0], p[1]]);
      a.target = w.site.id;
      a.stuck = 0;
      a.search = 0;
      const [x, y] = a.route.at(-1);
      a.angle = Math.atan2(y - a.y, x - a.x);
      c.recruited = (c.recruited || 0) + 1;
    }
}
function setDirective(colony, value) {
  const c = colonies[colony];
  if (!c) throw new RangeError("Unknown colony");
  if (value === null) {
    c.directive = null;
    return;
  }
  const { shares, expires } = value;
  if (!Array.isArray(shares) || shares.length > MAX_SITES)
    throw new RangeError("Invalid shares");
  if (!Number.isInteger(expires) || expires <= tick || expires > tick + 3600)
    throw new RangeError("Invalid expiry");
  let total = 0;
  const seen = new Set();
  for (const s of shares) {
    if (!c.sites.some((v) => v.id === s?.site))
      throw new RangeError("Site is not known to this colony");
    if (seen.has(s.site)) throw new RangeError("Duplicate site");
    seen.add(s.site);
    if (!Number.isFinite(s.share) || s.share < 0 || s.share > 1)
      throw new RangeError("Invalid share");
    total += s.share;
  }
  if (total > 1 + 1e-9) throw new RangeError("Shares exceed the workforce");
  c.directive = {
    shares: shares.map((s) => ({ site: s.site, share: s.share })),
    expires,
  };
}
// What one colony may know. No rival stores, unseen food or random state.
function colonyObservation(colony) {
  const c = colonies[colony];
  if (!c) throw new RangeError("Unknown colony");
  const mine = ants.filter((a) => a.c === c);
  return {
    version: 1,
    tick,
    colony,
    species: c.species,
    weather: env.sky,
    goal: scoreboard(),
    scenario: map,
    nest: [c.x, c.y],
    self: {
      workers: mine.length,
      idle: mine.filter(isIdle).length,
      carrying: mine.filter((a) => a.carrying).length,
      sugar: c.sugar,
      protein: c.protein,
      brood: c.brood.length,
      needsProtein: needProtein(c),
      delivered: c.delivered,
      starved: c.losses,
      aged: c.aged,
      broodLost: c.failed,
    },
    sites: c.sites.map((s) => ({
      id: s.id,
      x: s.x,
      y: s.y,
      kind: s.kind,
      loads: s.loads,
      misses: s.misses,
      strength: s.strength,
      age: tick - s.last,
      route: s.route.map((p) => [p[0], p[1]]),
    })),
    contacts: c.contacts.map((e) => ({ ...e })),
    directive: c.directive && JSON.parse(JSON.stringify(c.directive)),
  };
}

const CHECKPOINT_VERSION = 2; // 1: classic rules, no round options
const GRIDS = () => ({
  homeField,
  foodField,
  otherTrail,
  lureField,
  foodGrid,
  wallGrid,
  rich,
  rough,
});
const sparse = (grid) => {
  const out = [];
  for (let i = 0; i < grid.length; i++) if (grid[i]) out.push(i, grid[i]);
  return out;
};
function fill(grid, pairs) {
  grid.fill(0);
  for (let k = 0; k < pairs.length; k += 2) grid[pairs[k]] = pairs[k + 1];
}
function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function checkpointBody() {
  const grids = {};
  for (const [name, grid] of Object.entries(GRIDS())) grids[name] = sparse(grid);
  return {
    version: CHECKPOINT_VERSION,
    config: JSON.parse(JSON.stringify(config)),
    env: JSON.parse(JSON.stringify(env)),
    map,
    seed: roundSeed,
    rng: state,
    tick,
    stored,
    antCap,
    decay: pheromoneDecay,
    contacts,
    result,
    events: events.map((e) => ({ ...e })),
    marked: marked.slice(),
    grids,
    colonies: colonies.map(({ trail, ...c }) => JSON.parse(JSON.stringify(c))),
    ants: ants.map(({ c, meal, ...a }) => ({
      ...JSON.parse(JSON.stringify(a)),
      colony: c.id,
      meal: meal ? { ...meal, f: meal.f ? meal.f.id : null } : null,
    })),
    sources: sources.map(({ guests, ...f }) => ({ ...f, loads: f.loads.slice() })),
    history: history.map((r) => r.slice()),
  };
}
function checkpoint() {
  const body = checkpointBody();
  return { body, checksum: fnv(JSON.stringify(body)) };
}
const stateHash = () => fnv(JSON.stringify(checkpointBody()));

function require_(ok, what) {
  if (!ok) throw new RangeError("Damaged checkpoint: " + what);
}
// Everything is checked before the running world is touched.
function validateCheckpoint(data) {
  require_(data && typeof data === "object", "not an object");
  const b = data.body;
  require_(b && typeof b === "object", "no body");
  require_(b.version === 1 || b.version === CHECKPOINT_VERSION, "unsupported version");
  require_(data.checksum === fnv(JSON.stringify(b)), "checksum mismatch");
  require_(["duel", "pass", "lab", "solo", "drought"].includes(b.map), "map");
  const { options, cells } = savedOptions(b);
  const width = options.size === "large" ? 1440 : 960,
    height = options.size === "large" ? 900 : 600;
  if (b.version > 1)
    require_(
      b.env && Number.isInteger(b.env.rng) && b.env.rng > 0 && Array.isArray(b.env.aphids) &&
        b.env.aphids.every((i) => Number.isInteger(i) && i >= 0 && i < cells),
      "environment",
    );
  require_(Number.isInteger(b.rng) && b.rng > 0 && b.rng < 2147483647, "random state");
  require_(Number.isSafeInteger(b.tick) && b.tick >= 0, "tick");
  require_(Array.isArray(b.colonies) && b.colonies.length >= 1 && b.colonies.length <= 2, "colonies");
  require_(Array.isArray(b.ants) && b.ants.length <= 2000, "workers");
  require_(Array.isArray(b.marked) && b.marked.every((i) => Number.isInteger(i) && i >= 0 && i < cells), "active cells");
  for (const name of Object.keys(GRIDS())) {
    const pairs = b.grids?.[name];
    require_(Array.isArray(pairs) && pairs.length % 2 === 0, name);
    for (let k = 0; k < pairs.length; k += 2)
      require_(
        Number.isInteger(pairs[k]) && pairs[k] >= 0 && pairs[k] < cells && Number.isFinite(pairs[k + 1]),
        name,
      );
  }
  for (const a of b.ants) {
    require_(a && b.colonies[a.colony], "worker colony");
    require_(Number.isFinite(a.x) && Number.isFinite(a.y) && a.x >= 0 && a.x < width && a.y >= 0 && a.y < height, "worker position");
    require_(Array.isArray(a.route) && Array.isArray(a.path), "worker memory");
    if (a.meal)
      require_(Number.isInteger(a.meal.tile) && (a.meal.f === null || b.sources?.[a.meal.f]), "meal");
  }
  require_(Array.isArray(b.sources) && Array.isArray(b.history) && Array.isArray(b.events), "lists");
  return JSON.parse(JSON.stringify(b));
}
function savedOptions(b) {
  let options;
  try {
    options = roundOptions(b.version === 1 ? { rules: 1 } : b.config, b.map);
  } catch (error) {
    throw new RangeError("Damaged checkpoint: " + error.message);
  }
  return { options, cells: options.size === "large" ? 360 * 225 : 240 * 150 };
}
function restore(data) {
  const b = validateCheckpoint(data);
  config = savedOptions(b).options;
  allocate(config.size);
  env = b.version === 1 ? newEnvironment(b.seed) : b.env;
  map = b.map;
  roundSeed = b.seed;
  setupLab();
  state = b.rng;
  tick = b.tick;
  stored = b.stored;
  antCap = b.antCap;
  pheromoneDecay = b.decay;
  contacts = b.contacts;
  result = b.result;
  events = b.events;
  history = b.history;
  side = 0;
  selected = null;
  for (const [name, grid] of Object.entries(GRIDS())) fill(grid, b.grids[name]);
  active.fill(0);
  marked.length = 0;
  for (const i of b.marked) {
    active[i] = 1;
    marked.push(i);
  }
  crowd.fill(0);
  counted.length = 0;
  const added = b.version === 1 ? { species: "lasius", brain: 1, level: 0, predation: 0 } : {};
  colonies = b.colonies.map((c) => ({ ...c, ...added, trail: fields[c.id] }));
  for (const [i, saved] of b.sources.entries())
    Object.assign(sources[i], saved, { guests: new Set() });
  ants = b.ants.map(({ colony, meal, ...a }) => {
    const worker = { ...a, c: colonies[colony] };
    if (meal) {
      worker.meal = { ...meal, f: meal.f === null ? undefined : sources[meal.f] };
      if (worker.meal.f) worker.meal.f.guests.add(worker);
      else owner[meal.tile] = worker;
    }
    return worker;
  });
}

// Render data for a remote client. With a viewpoint, hide what that colony cannot know.
function view(viewpoint = null) {
  const c = viewpoint === null ? null : colonies[viewpoint];
  // Visibility is stamped once per call: nest, remembered sites and the surroundings of own workers.
  const mask = c && new Uint8Array(GRID_W * GRID_H);
  const stamp = (x, y, r) => {
    const x1 = Math.min(GRID_W - 1, (x + r) >> 2),
      y1 = Math.min(GRID_H - 1, (y + r) >> 2);
    for (let v = Math.max(0, (y - r) >> 2); v <= y1; v++)
      for (let u = Math.max(0, (x - r) >> 2); u <= x1; u++) mask[idx(u, v)] = 1;
  };
  if (c) {
    stamp(c.x, c.y, 60);
    for (const s of c.sites) stamp(s.x, s.y, SITE_RADIUS);
    for (const a of ants) if (a.c === c) stamp(a.x, a.y, 24);
  }
  const seen = (x, y) => !c || mask[idx(x >> 2, y >> 2)] === 1;
  const cell = (i) => seen((i % GRID_W) * CELL + 2, Math.floor(i / GRID_W) * CELL + 2);
  const thin = (grid, filter) => {
    const out = [];
    for (let i = 0; i < grid.length; i++)
      if (grid[i] > 0.02 && (!filter || filter(i))) out.push(i, Math.round(grid[i] * 100) / 100);
    return out;
  };
  const food = thin(foodGrid, c && cell);
  const rival = (name) => c && (c.id ? "foodField" : "otherTrail") === name;
  return {
    map,
    size: config.size,
    options: JSON.parse(JSON.stringify(config)),
    goal: scoreboard(),
    weather: env.sky,
    predator: env.predator && seen(env.predator.x, env.predator.y) ? { x: env.predator.x, y: env.predator.y } : null,
    seed: roundSeed,
    tick,
    stored: c ? c.delivered : stored,
    antCap,
    result,
    contacts,
    events: events.filter((e) => seen(e.x, e.y)),
    grids: {
      homeField: thin(homeField, c && cell),
      foodField: rival("foodField") ? [] : thin(foodField),
      otherTrail: rival("otherTrail") ? [] : thin(otherTrail),
      lureField: thin(lureField, c && cell),
      foodGrid: food,
      wallGrid: thin(wallGrid),
      rich: thin(rich, c && cell),
      rough: thin(rough),
    },
    colonies: colonies.map((k) =>
      c && k !== c
        ? { id: k.id, x: k.x, y: k.y, species: k.species, level: k.level, hidden: true, delivered: k.delivered }
        : {
            id: k.id,
            x: k.x,
            y: k.y,
            species: k.species,
            level: k.level,
            predation: k.predation,
            delivered: k.delivered,
            sugar: k.sugar,
            protein: k.protein,
            brood: k.brood.map((e) => ({ ...e })),
            born: k.born,
            aged: k.aged,
            losses: k.losses,
            failed: k.failed,
            shares: k.shares,
            retreats: k.retreats,
            denied: k.denied,
            rejected: k.rejected,
            ledger: { ...k.ledger },
          },
    ),
    ants: ants
      .filter((a) => a.c === c || seen(a.x, a.y))
      .map((a) => [
        Math.round(a.x * 10) / 10,
        Math.round(a.y * 10) / 10,
        Math.round(a.angle * 100) / 100,
        a.c.id,
        +a.nurse,
        +a.carrying,
        a.quality || 0,
        +!!a.meal,
      ]),
    sources: c
      ? []
      : sources.map((f) => ({
          grade: f.grade,
          limit: f.limit,
          busy: f.guests.size,
          loads: f.loads.slice(),
          blocked: f.blocked,
          declined: f.declined,
        })),
  };
}
// Client side of view(): replaces local state for drawing only. Never tick after this.
let shownGoal = null; // scoreboard of a server-side world
function showView(v) {
  shownGoal = v.goal;
  config = v.options;
  allocate(v.size);
  env = { ...newEnvironment(v.seed), sky: v.weather, predator: v.predator };
  map = v.map;
  if (sources.length !== (v.map === "lab" ? 2 : 0)) setupLab();
  tick = v.tick;
  stored = v.stored;
  antCap = v.antCap;
  result = v.result;
  contacts = v.contacts;
  events = v.events;
  for (const [name, grid] of Object.entries(GRIDS())) fill(grid, v.grids[name]);
  colonies = v.colonies.map((c) => ({
    ...agencyFields(),
    sugar: 0,
    protein: 0,
    brood: [],
    born: 0,
    aged: 0,
    losses: 0,
    failed: 0,
    shares: 0,
    retreats: 0,
    denied: 0,
    rejected: 0,
    ...c,
    trail: fields[c.id],
  }));
  ants = v.ants.map(([x, y, angle, c, nurse, carrying, quality, meal]) => ({
    x,
    y,
    angle,
    c: colonies[c],
    nurse: !!nurse,
    carrying: !!carrying,
    quality,
    meal: meal ? { f: null } : null,
    route: [],
    trips: 0,
    age: 0,
    fuel: 0,
    density: 0,
  }));
  v.sources.forEach((f, i) => {
    Object.assign(sources[i], {
      grade: f.grade,
      limit: f.limit,
      guests: new Set(Array.from({ length: f.busy }, (_, n) => n)),
      loads: f.loads,
      blocked: f.blocked,
      declined: f.declined,
    });
  });
  selected = null;
}
