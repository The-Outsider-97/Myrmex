const GRID_W = 240;
const GRID_H = 150;
const CELL = 4;
const W = GRID_W * CELL; // 960
const H = GRID_H * CELL; // 600

const NEST_GR = 6;

// Fields
const homeField = new Float32Array(GRID_W * GRID_H);
const foodField = new Float32Array(GRID_W * GRID_H);
const lureField = new Float32Array(GRID_W * GRID_H);
const foodGrid = new Float32Array(GRID_W * GRID_H);
const wallGrid = new Uint8Array(GRID_W * GRID_H);

// State
let ants = [];
let antCap = 250;
let stored = 0;
let tick = 0;
let pheromoneDecay = 0.996;

let tool = "food";
let brush = 4;

const idx = (gx, gy) => gy * GRID_W + gx;

function sample(field, gx, gy) {
  gx |= 0;
  gy |= 0;
  if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return 0;
  return field[idx(gx, gy)];
}

const rich = new Uint8Array(foodGrid.length),
  rough = new Uint8Array(foodGrid.length);
const crowd = new Uint16Array(foodGrid.length);
let selected = null;
const blocked = (x, y) =>
  x < 0 || y < 0 || x >= W || y >= H || wallGrid[idx(x >> 2, y >> 2)];
const difference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
let state = 1;
function random() {
  state = (state * 16807) % 2147483647;
  return state / 2147483647;
}
const active = new Uint8Array(foodGrid.length),
  marked = [];
function mark(i) {
  if (!active[i]) {
    active[i] = 1;
    marked.push(i);
  }
}
const otherTrail = new Float32Array(foodGrid.length);
const fields = [foodField, otherTrail];
const colors = ["#48e2ff", "#ff8069"],
  names = ["Azure", "Coral"];
const foods = ["mixed food", "nectar", "protein"];
let colonies = [],
  side = 0,
  contacts = 0,
  result = "",
  events = [],
  map = "duel";
const nest = (x, y) =>
  colonies.some((c) => Math.hypot(x * 4 - c.x, y * 4 - c.y) < 27);
const population = (c) => ants.reduce((n, a) => n + (a.c === c), 0);
function spawnAntAt(x, y, c = colonies[side]) {
  if (population(c) >= antCap || blocked(x, y)) return;
  const a = {
    x,
    y,
    c,
    angle: random() * Math.PI * 2,
    carrying: false,
    route: [],
    path: [],
    wait: 0,
    trips: 0,
    age: 20 + Math.floor(random() * 75),
    lifetime: 330 + Math.floor(random() * 230),
    fuel: 0.6,
    empty: 0,
    nurse: false,
    homing: false,
    search: 0,
    stuck: 0,
    density: 0,
    speed: 1.1 + random() * 0.5,
    wander: random() * 1000,
    cooldown: 0,
    fight: 0,
    retreat: 0,
    assist: 0,
    detour: 0,
    target: 0,
  };
  ants.push(a);
  return a;
}
// Simulation time is compressed. Personal fuel is separate from delivered stores.
const inside = (a) => (a.x - a.c.x) ** 2 + (a.y - a.c.y) ** 2 < 24 ** 2;
const needProtein = (c) =>
  c.protein <
  3 +
    c.brood.reduce(
      (s, e) => s + (e.age < 18 ? (18 - Math.max(6, e.age)) / 6 : 0),
      0,
    );
function feed(a) {
  const amount = Math.max(0, Math.min(a.c.sugar, 0.72 - a.fuel));
  a.c.sugar -= amount;
  a.c.ledger.sugarEaten += amount;
  a.fuel += amount;
}
