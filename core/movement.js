function clearSight(a, b) {
  const steps = Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 1.8);
  for (let k = 1; k < steps; k++)
    if (
      blocked(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps)
    )
      return false;
  return true;
}
// Organise by proximity. Each ant can engage one opponent at a time.
let bins = [],
  binsAcross = 0,
  binsDown = 0;
const usedBins = [];
function encounters() {
  if (colonies.length < 2) return;
  if (binsAcross !== Math.ceil(W / 16)) {
    binsAcross = Math.ceil(W / 16);
    binsDown = Math.ceil(H / 16);
    bins = Array.from({ length: binsAcross * binsDown }, () => []);
    usedBins.length = 0;
  }
  for (const b of usedBins) b.length = 0;
  usedBins.length = 0;
  for (const a of ants) {
    const bin = bins[(a.y >> 4) * binsAcross + (a.x >> 4)];
    if (!bin.length) usedBins.push(bin);
    bin.push(a);
  }
  for (const a of ants) {
    if (a.nurse || a.c.id || a.cooldown || a.wait) continue;
    const gx = a.x >> 4,
      gy = a.y >> 4;
    search: for (let y = Math.max(0, gy - 1); y <= Math.min(binsDown - 1, gy + 1); y++)
      for (let x = Math.max(0, gx - 1); x <= Math.min(binsAcross - 1, gx + 1); x++)
        for (const b of bins[y * binsAcross + x]) {
          if (
            b.nurse ||
            !b.c.id ||
            b.cooldown ||
            b.wait ||
            Math.hypot(a.x - b.x, a.y - b.y) > 6
          )
            continue;
          const mx = (a.x + b.x) / 2,
            my = (a.y + b.y) / 2;
          if (
            !clearSight(a, b) ||
            blocked(mx, my) ||
            blocked(a.x, b.y) ||
            blocked(b.x, a.y)
          )
            continue;
          const support = [0, 0];
          for (let v = Math.max(0, gy - 2); v <= Math.min(binsDown - 1, gy + 2); v++)
            for (let u = Math.max(0, gx - 2); u <= Math.min(binsAcross - 1, gx + 2); u++)
              for (const friend of bins[v * binsAcross + u]) {
                if (
                  friend.nurse ||
                  friend.homing ||
                  friend === a ||
                  friend === b ||
                  friend.carrying ||
                  friend.wait ||
                  friend.cooldown ||
                  Math.hypot(friend.x - mx, friend.y - my) > 26 ||
                  !clearSight(friend, { x: mx, y: my })
                )
                  continue;
                support[friend.c.id]++;
                friend.assist = 14;
                friend.ax = mx;
                friend.ay = my;
              }
          const might = [a.c, b.c].map((k) => SPECIES[k.species].combat * (1 + support[k.id]));
          const loser = random() < might[1] / (might[0] + might[1]) ? a : b;
          for (const ant of [a, b]) {
            release(ant);
            ant.cooldown = 85;
            ant.fight = 10;
            ant.assist = 0;
            ant.fuel = Math.max(0, ant.fuel - 0.035);
          }
          loser.retreat = 25;
          loser.c.retreats++;
          loser.route = [];
          loser.angle = Math.atan2(loser.c.y - loser.y, loser.c.x - loser.x);
          contacts++;
          for (const k of [a.c, b.c]) k.contacts.push({ x: mx, y: my, tick });
          events.push({ x: mx, y: my, end: tick + 24 });
          break search;
        }
  }
}
function updateAnt(a) {
  const x = a.x,
    y = a.y,
    g = x >> 2,
    h = y >> 2,
    i = idx(g, h);
  const c = a.c,
    trail = c.trail,
    smart = c.brain === 2;
  if (a.cooldown) a.cooldown--;
  if (a.fight) {
    a.fight--;
    return;
  }
  if (a.meal) {
    if (--a.meal.left === 0) finishMeal(a);
    return;
  }
  if (a.avoid > 0) a.avoid--;
  if (a.nurse) {
    a.angle += (random() - 0.5) * 0.5;
    if ((x - c.x) ** 2 + (y - c.y) ** 2 > 13 ** 2)
      a.angle = Math.atan2(c.y - y, c.x - x);
    a.x += Math.cos(a.angle) * 0.24;
    a.y += Math.sin(a.angle) * 0.24;
    return;
  }
  let count = -1;
  for (let v = Math.max(0, h - 2); v <= Math.min(GRID_H - 1, h + 2); v++)
    for (let u = Math.max(0, g - 2); u <= Math.min(GRID_W - 1, g + 2); u++)
      count += crowd[idx(u, v)];
  a.density = count;
  if (a.wait) {
    a.wait--;
    return;
  }
  const dx = c.x - x,
    dy = c.y - y,
    d = Math.hypot(dx, dy);
  if (a.carrying && d < NEST_GR * CELL) {
    stored++;
    c.delivered++;
    rememberSite(a);
    unload(a);
    a.retreat = 0;
    a.assist = 0;
    a.detour = 0;
    a.trips++;
    a.carrying = false;
    a.route = a.path;
    a.path = [];
    a.angle += Math.PI;
    a.stuck = 0;
    if (a.quality === 2 && !needProtein(c)) a.route = [];
    return;
  }
  if (!a.carrying && a.fuel < 0.22 && d >= 24 && !a.homing && !a.outbound) {
    a.homing = true;
    a.route = [];
    a.assist = 0;
  }
  if (a.outbound) a.outbound--;
  if (a.homing && d < 24) {
    a.outbound = 320;
    feed(a);
    a.wait = 18;
    a.homing = false;
    a.angle += Math.PI;
    a.detour = 0;
    return;
  }
  if (
    !a.carrying &&
    !a.retreat &&
    !a.homing &&
    !avoidSite(a, i) &&
    (foodGrid[i] || station[i]) &&
    (rich[i] !== 2 || needProtein(c)) &&
    beginMeal(a, i)
  )
    return;
  mark(i);
  if (a.carrying) {
    const last = a.path.at(-1);
    if (Math.hypot(x - last[0], y - last[1]) > 13 && a.path.length < 180)
      a.path.push([x, y]);
    if (random() < a.advertise / (1 + 0.42 * count))
      trail[i] = Math.min(10, trail[i] + 0.65 * SPECIES[c.species].deposit);
  } else homeField[i] = Math.min(6, homeField[i] + 0.075);
  while (a.route.length) {
    const p = a.route.at(-1);
    if (Math.hypot(p[0] - x, p[1] - y) > 5) break;
    a.route.pop();
    a.stuck = 0;
    if (!a.route.length && !foodGrid[i] && !station[i]) {
      missSite(a);
      // Experienced foragers keep looking longer at a site that used to pay.
      a.search = smart ? 70 + 8 * Math.min(10, a.trips) : 70;
      a.sx = x;
      a.sy = y;
    }
  }
  if (a.route.length && ++a.stuck > (smart ? 52 + 6 * Math.min(10, a.trips) : 52)) {
    a.route = [];
    a.stuck = 0;
  }
  const p = a.route.at(-1);
  const retreat = a.retreat > 0 || a.homing,
    assist = a.assist > 0 && !a.carrying;
  if (a.retreat) a.retreat--;
  if (assist) a.assist--;
  const target = retreat
    ? Math.atan2(dy, dx)
    : assist
      ? Math.atan2(a.ay - y, a.ax - x)
      : a.carrying
        ? Math.atan2(dy, dx)
        : p
          ? Math.atan2(p[1] - y, p[0] - x)
          : null;
  const agreement =
    p && trail[i] > 0.06 && Math.abs(difference(target, a.angle)) < 0.8;
  if (a.search && !a.carrying && !retreat && !assist) {
    a.search--;
    a.angle += 0.105;
    if (Math.hypot(x - a.sx, y - a.sy) > 21)
      a.angle += 0.32 * difference(Math.atan2(a.sy - y, a.sx - x), a.angle);
  }
  if (smart && !a.carrying && !retreat && !assist && !p && threatened(a, x, y))
    a.angle += 0.25 * difference(Math.atan2(y - a.danger[1], x - a.danger[0]), a.angle);
  a.wander += 0.13;
  if (!a.detour) {
    if (target !== null) {
      const err = difference(target, a.angle);
      a.angle += Math.min(0.6, Math.max(-0.6, err * (p ? 0.52 : 0.32)));
    }
    if (!a.carrying && !retreat && !assist) {
      let max = 0,
        turn = 0;
      for (const offset of [0, -0.55, 0.55, -1, 1]) {
        const theta = a.angle + offset;
        const sx = x + 8 * Math.cos(theta),
          sy = y + 8 * Math.sin(theta);
        if (blocked(sx, sy) || blocked((x + sx) / 2, (y + sy) / 2)) continue;
        const j = idx(sx >> 2, sy >> 2);
        if (
          avoidSite(a, j) ||
          (foodGrid[j] && rich[j] === 2 && !needProtein(c))
        )
          continue;
        const site = sources[station[j] - 1];
        let score =
          ((a.avoid ? 0.025 : a.search ? 0.08 : 1) * Math.log1p(trail[j]) +
            lureField[j] * 2 +
            (site
              ? 8 / (1 + site.guests.size)
              : foodGrid[j]
                ? rich[j] === 2
                  ? needProtein(c)
                    ? 12
                    : 2
                  : c.sugar < 5
                    ? 14
                    : 8
                : 0)) *
          (1 - 0.28 * Math.abs(offset));
        if (smart && threatened(a, sx, sy)) score *= 0.2;
        if (score > max) {
          max = score;
          turn = offset;
        }
      }
      if (max > 0.02) a.angle += turn * (p ? 0.09 : 0.52);
    }
  } else a.detour--;
  a.angle +=
    (Math.sin(a.wander) * 0.072 + (random() - 0.5) * 0.24) *
    (agreement ? 0.32 : target !== null ? 0.64 : 1);
  const speed =
    a.speed *
    (config.weather && d >= 24 ? weatherSpeed(a) : 1) *
    (0.55 + 0.45 * Math.min(1, a.fuel / 0.25)) *
    (a.carrying ? 0.9 : 1) *
    (agreement ? 1.22 : 1) *
    (rough[i] ? 0.48 : 1);
  const nx = x + speed * Math.cos(a.angle),
    ny = y + speed * Math.sin(a.angle);
  if (blocked(nx, ny) || blocked(nx, y) || blocked(x, ny)) {
    const sign = random() < 0.5 ? 1 : -1;
    for (const delta of [1.35, -1.35, 1.95, -1.95, Math.PI]) {
      const theta = a.angle + sign * delta;
      if (!blocked(x + 3 * Math.cos(theta), y + 3 * Math.sin(theta))) {
        a.angle = theta;
        break;
      }
    }
    a.detour = 9 + Math.floor(random() * 28);
    return;
  }
  a.x = nx;
  a.y = ny;
}

// A predator alarm is remembered for half a minute and steered around.
function threatened(a, x, y) {
  return !!a.danger && a.danger[2] > tick && (x - a.danger[0]) ** 2 + (y - a.danger[1]) ** 2 < 44 ** 2;
}
