const canvas = document.getElementById("cv");
const ctx = canvas.getContext("2d");

canvas.width = W;
canvas.height = H;
let pointer = null;
// Offscreen pheromone canvas
const offscreen = document.createElement("canvas");
offscreen.width = GRID_W;
offscreen.height = GRID_H;
const offCtx = offscreen.getContext("2d");
let imgData = offCtx.createImageData(GRID_W, GRID_H);
let imgBytes = imgData.data;
// Large maps have more cells; the page scales the canvas to fit.
function fitCanvas() {
  if (canvas.width === W && offscreen.width === GRID_W) return;
  canvas.width = W;
  canvas.height = H;
  offscreen.width = GRID_W;
  offscreen.height = GRID_H;
  imgData = offCtx.createImageData(GRID_W, GRID_H);
  imgBytes = imgData.data;
}

function syncLab() {
  for (const f of sources) {
    $("grade" + f.id).value = f.grade;
    $("slots" + f.id).value = f.limit;
  }
}
function drawLab() {
  for (const f of sources) {
    const { y, grade, limit, guests } = f;
    ctx.fillStyle = ["#796839", "#bd9634", "#ffcb47"][grade];
    ctx.beginPath();
    ctx.arc(480, y, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffdf86";
    ctx.stroke();
    ctx.fillStyle = "#ffdea2";
    ctx.fillText(f.name + " · " + levels[grade], 480, y - 32);
    for (let k = 0; k < limit; k++) {
      ctx.beginPath();
      ctx.arc(480 + 7 * (k - (limit - 1) / 2), y + 31, 2.6, 0, Math.PI * 2);
      if (k < guests.size) ctx.fill();
      else ctx.stroke();
    }
  }
}
function labPanel() {
  if (!sources.length) return;
  for (const f of sources) {
    $("output" + f.id).textContent =
      f.guests.size +
      " feeding · " +
      f.loads[0] +
      " Azure / " +
      f.loads[1] +
      " Coral loads · " +
      f.blocked +
      " full · " +
      f.declined +
      " declined";
  }
  const plot = $("plot"),
    g = plot.getContext("2d");
  g.clearRect(0, 0, plot.width, plot.height);
  const data = history.slice(-61),
    peak = Math.max(
      4,
      ...data.flatMap((r, i) =>
        i
          ? [
              r[11] + r[12] - data[i - 1][11] - data[i - 1][12],
              r[18] + r[19] - data[i - 1][18] - data[i - 1][19],
            ]
          : [],
      ),
    );
  for (let j = 1; j < data.length; j++)
    for (let k = 0; k < 2; k++) {
      const m = 11 + 7 * k,
        h =
          (48 *
            (data[j][m] +
              data[j][m + 1] -
              data[j - 1][m] -
              data[j - 1][m + 1])) /
          peak;
      g.fillStyle = k ? "#b59aff" : "#f9ce70";
      g.fillRect((60 - data.length + j) * 5 + k * 2, 50 - h, 2, h);
    }
}
function render() {
  fitCanvas();
  ctx.fillStyle = "#0a0e1a";
  ctx.fillRect(0, 0, W, H);

  const signals = $("signals").checked;
  // ---- Build pheromone + food + wall image in one pass ----
  for (let i = 0; i < GRID_W * GRID_H; i++) {
    const p = i * 4;
    const h = Math.min(1, homeField[i] * 0.12),
      o = Math.min(1, otherTrail[i] * 0.35);
    const f = Math.min(1, foodField[i] * 0.35);
    const l = Math.min(1, lureField[i] * 0.5);
    const w = wallGrid[i];
    const fd = foodGrid[i];

    let r, g, b;
    if (w === 2) {
      r = 30;
      g = 76;
      b = 132;
    } else if (w) {
      r = 95;
      g = 110;
      b = 136;
    } else if (fd && rich[i] === 2) {
      r = 193;
      g = 126;
      b = 255;
    } else if (fd && rich[i]) {
      r = 255;
      g = 202;
      b = 75;
    } else if (fd > 0) {
      const fa = Math.min(1, fd / 6);
      r = 40 + fa * 60;
      g = 130 + fa * 110;
      b = 50 + fa * 20;
    } else {
      r = o * 186 + f * 10 + l * 145 + h * 24;
      g = o * 56 + f * 141 + l * 77 + h * 24;
      b = o * 39 + f * 193 + l * 178 + h * 24;
      if (!signals) r = g = b = 0;
    }
    if (!w && !fd) {
      r += rough[i] ? 84 : 8;
      g += rough[i] ? 54 : 14;
      b += rough[i] ? 39 : 24;
    }
    imgBytes[p] = r < 255 ? r : 255;
    imgBytes[p + 1] = g < 255 ? g : 255;
    imgBytes[p + 2] = b < 255 ? b : 255;
    imgBytes[p + 3] = 255;
  }

  offCtx.putImageData(imgData, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(offscreen, 0, 0, W, H);
  ctx.imageSmoothingEnabled = true;

  ctx.textAlign = "center";
  ctx.font = "bold 13px system-ui";
  for (const c of colonies) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 24, 0, Math.PI * 2);
    ctx.strokeStyle = colors[c.id];
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = colors[c.id] + "25";
    ctx.fill();
    ctx.fillStyle = colors[c.id];
    ctx.fillText(names[c.id] + " · " + SPECIES[c.species].latin, c.x, c.y - 33);
    for (let k = 1; k <= c.level; k++) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 24 + 4 * k, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  drawLab();
  for (const e of events) {
    ctx.strokeStyle = "#ffda83";
    ctx.beginPath();
    ctx.arc(e.x, e.y, 6 + (tick + 24 - e.end) * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const a of ants) {
    ctx.fillStyle = a.nurse ? "#f2f6ff" : colors[a.c.id];
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle);
    ctx.beginPath();
    ctx.ellipse(-1.6, 0, 1.9, 1.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1.45, 0, 1.15, 0, Math.PI * 2);
    ctx.fill();
    if (a.meal) {
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (a.carrying) {
      ctx.fillStyle = ["#a2ff7a", "#ffce45", "#c386ff"][a.quality];
      ctx.beginPath();
      ctx.arc(4, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (env.predator) {
    const p = env.predator;
    ctx.fillStyle = "#c01838";
    ctx.strokeStyle = "#ffd0d8";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffd0d8";
    ctx.fillText("Predator", p.x, p.y - 10);
  }
  if (env.sky !== "clear") {
    ctx.fillStyle = env.sky === "rain" ? "#5a7ac822" : "#ff782818";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(env.sky === "rain" ? "Rain: trails wash out, workers slow" : "Heat: workers slow outside", W / 2, 18);
  }
  if (selected) {
    ctx.strokeStyle = "#fff";
    ctx.beginPath();
    ctx.arc(selected.x, selected.y, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(selected.x, selected.y);
    for (let j = selected.route.length - 1; j >= 0; j--)
      ctx.lineTo(...selected.route[j]);
    ctx.setLineDash([3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (pointer && tool !== "inspect") {
    ctx.strokeStyle = "#ffffffaa";
    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, brush * CELL, 0, Math.PI * 2);
    ctx.stroke();
  }
}
