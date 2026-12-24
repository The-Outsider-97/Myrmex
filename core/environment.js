// Weather, a predator, regrowing aphid patches and nest growth. Own random stream, all optional.
let env = newEnvironment(1);

function newEnvironment(seed) {
  return { rng: ((seed * 48271) % 2147483646) + 1, sky: "clear", until: 0, predator: null, aphids: [] };
}
function envRandom() {
  env.rng = (env.rng * 16807) % 2147483647;
  return env.rng / 2147483647;
}
function alarm(a, x, y) {
  a.danger = [Math.round(x), Math.round(y), tick + 900];
}
function stepWeather() {
  if (tick < env.until) return;
  if (tick % 1800) {
    env.sky = "clear";
    return;
  }
  const r = envRandom();
  env.sky = r < 0.25 ? "rain" : r < 0.5 ? "heat" : "clear";
  env.until = env.sky === "clear" ? tick : tick + 600;
  if (env.sky === "rain") rain();
}
function stepPredator() {
  let p = env.predator;
  if (!p) {
    if (tick % 2400 !== 900) return;
    const along = envRandom(),
      top = envRandom() < 0.5;
    p = env.predator = { x: 20 + along * (W - 40), y: top ? 10 : H - 10, angle: top ? Math.PI / 2 : -Math.PI / 2, until: tick + 900, fed: 0 };
  }
  if (tick >= p.until) {
    env.predator = null;
    return;
  }
  let prey = null,
    near = 90;
  for (const a of ants) {
    const d = Math.hypot(a.x - p.x, a.y - p.y);
    if (d < near && !inside(a)) (near = d), (prey = a);
  }
  p.angle = prey
    ? Math.atan2(prey.y - p.y, prey.x - p.x)
    : p.angle + (envRandom() - 0.5) * 0.3;
  p.x = Math.max(4, Math.min(W - 5, p.x + 0.55 * Math.cos(p.angle)));
  p.y = Math.max(4, Math.min(H - 5, p.y + 0.55 * Math.sin(p.angle)));
  if (tick % 45) return;
  const close = ants.filter((a) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 < 40 ** 2);
  for (const a of close) alarm(a, p.x, p.y);
  if (close.filter((a) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 < 24 ** 2).length >= 5) {
    env.predator = null; // mobbed off
    return;
  }
  if (prey && Math.hypot(prey.x - p.x, prey.y - p.y) < 8) {
    retire(prey);
    if (selected === prey) selected = null;
    ants.splice(ants.indexOf(prey), 1);
    prey.c.predation++;
  }
}
function stepEnvironment() {
  if (config.weather) stepWeather();
  if (config.predators) stepPredator();
  if (tick % 150 === 0)
    for (const i of env.aphids)
      if (!wallGrid[i]) {
        rich[i] = 1;
        foodGrid[i] = Math.min(3, foodGrid[i] + 1);
      }
  if (config.growth && tick % 30 === 0)
    for (const c of colonies)
      if (c.level < 3 && population(c) >= 45 + 15 * c.level && c.sugar >= 15) {
        c.sugar -= 15;
        c.ledger.sugarBuild += 15;
        c.level++;
      }
}
// Ground speed outside the nest.
function weatherSpeed(a) {
  if (env.sky === "rain") return 0.6;
  if (env.sky === "heat") return SPECIES[a.c.species].heat;
  return 1;
}
