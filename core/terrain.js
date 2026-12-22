function applyBrush(px, py) {
  const gx = Math.floor(px / CELL);
  const gy = Math.floor(py / CELL);
  if (tool === "inspect") {
    selected = ants.reduce(
      (best, a) =>
        !best ||
        Math.hypot(a.x - px, a.y - py) < Math.hypot(best.x - px, best.y - py)
          ? a
          : best,
      null,
    );
    return;
  }
  if (tool === "smite") {
    removeAntsInRadius(px / CELL, py / CELL, brush);
    if (!ants.includes(selected)) selected = null;
    return;
  }
  const r = brush;
  const r2 = r * r;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const x = gx + dx;
      const y = gy + dy;
      if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) continue;
      const i = idx(x, y);

      if (tool === "lure" || tool === "trail") mark(i);
      if (
        station[i] &&
        [
          "wall",
          "erase",
          "remove",
          "rough",
          "food",
          "nectar",
          "protein",
        ].includes(tool)
      )
        continue;
      if (
        owner[i] &&
        (["erase", "remove"].includes(tool) ||
          (["food", "nectar", "protein"].includes(tool) &&
            owner[i].meal.kind !== ["food", "nectar", "protein"].indexOf(tool)))
      )
        release(owner[i]);
      switch (tool) {
        case "protein":
        case "nectar":
        case "food":
          if (wallGrid[i] || nest(x + 0.5, y + 0.5)) break;
          const kind = tool === "protein" ? 2 : +(tool === "nectar");
          if (kind !== rich[i]) foodGrid[i] = 0;
          rich[i] = kind;
          foodGrid[i] = Math.min(20, foodGrid[i] + 3);
          break;
        case "remove":
          foodGrid[i] = rich[i] = 0;
          break;
        case "rough":
          if (!wallGrid[i] && !nest(x + 0.5, y + 0.5)) rough[i] = 1;
          break;
        case "trail":
          if (!wallGrid[i]) fields[side][i] = 3;
          break;
        case "wipe":
          homeField[i] = otherTrail[i] = foodField[i] = lureField[i] = 0;
          break;
        case "wall":
          if (
            nest(x + 0.5, y + 0.5) ||
            ants.some((a) => a.x >> 2 === x && a.y >> 2 === y)
          )
            break;
        case "erase":
          wallGrid[i] = +(tool === "wall");
          rich[i] =
            rough[i] =
            foodGrid[i] =
            homeField[i] =
            otherTrail[i] =
            foodField[i] =
            lureField[i] =
              0;
          break;
        case "lure":
          if (wallGrid[i]) break;
          lureField[i] = Math.min(lureField[i] + 1.5, 12);
          break;
        case "spawn":
          if (!wallGrid[i] && (!d2 || random() < 0.1))
            spawnAntAt(x * CELL + 2, y * CELL + 2);
          break;
      }
    }
  }
}

function removeAntsInRadius(gx, gy, r) {
  const r2 = r * r;

  ants = ants.filter((a) => {
    const agx = a.x / CELL;
    const agy = a.y / CELL;
    const dx = agx - gx;
    const dy = agy - gy;
    const keep = dx * dx + dy * dy > r2;
    if (!keep) release(a);
    return keep;
  });
}

function rain() {
  for (let i = 0; i < homeField.length; i++) {
    homeField[i] *= 0.05;
    foodField[i] *= 0.05;
    otherTrail[i] *= 0.05;
    lureField[i] *= 0.05;
  }
}

function setBrush(kind, x, y, radius, colony) {
  if (
    ![
      "food",
      "nectar",
      "protein",
      "wall",
      "erase",
      "wipe",
      "remove",
      "lure",
      "trail",
      "spawn",
      "smite",
      "rough",
    ].includes(kind) ||
    !Number.isInteger(colony) ||
    !colonies[colony] ||
    !Number.isInteger(radius) ||
    radius < 1 ||
    radius > 14 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    x >= W ||
    y < 0 ||
    y >= H
  )
    throw new RangeError("Invalid brush");
  tool = kind;
  brush = radius;
  side = colony;
}
