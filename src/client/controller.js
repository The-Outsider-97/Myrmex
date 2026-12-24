let simSpeed = 1,
  paused = false,
  remote = null; // set by host.js while a server-side world is authoritative
const $ = (id) => document.getElementById(id);
// Round setup: what the next round will be played with.
function readOptions(scenario) {
  const classic = $("classic").checked,
    metric = $("metric").value;
  const victory = metric
    ? { metric, target: Number($("target").value), basis: $("basis").value }
    : null;
  if (classic) return { rules: 1, victory };
  return {
    species: [$("species0").value, $("species1").value],
    size: scenario === "lab" ? "standard" : $("size").value,
    weather: $("weather").checked,
    predators: $("predators").checked,
    growth: $("growth").checked,
    victory,
  };
}
function describeSpecies() {
  for (const i of [0, 1]) {
    const s = SPECIES[$("species" + i).value];
    $("about" + i).textContent = names[i] + ": " + s.strength + ". Weak: " + s.weakness + ".";
  }
}
function syncVictory() {
  const metric = $("metric").value;
  $("target").disabled = !metric;
  $("basis").disabled = !metric || metric === "ants" || metric === "loads";
  if (metric === "ants") $("basis").value = "current";
  if (metric === "loads") $("basis").value = "total";
}
function writeOptions(o) {
  $("classic").checked = o.rules === 1;
  if (o.species) [0, 1].forEach((i) => ($("species" + i).value = o.species[i]));
  $("size").value = o.size || "standard";
  for (const key of ["weather", "predators", "growth"]) $(key).checked = !!o[key];
  $("metric").value = o.victory?.metric || "";
  if (o.victory) {
    $("target").value = o.victory.target;
    $("basis").value = o.victory.basis;
  }
  syncClassic();
  syncVictory();
  describeSpecies();
}
function syncClassic() {
  for (const key of ["species0", "species1", "size", "weather", "predators", "growth"])
    $(key).disabled = $("classic").checked;
}
for (const i of [0, 1]) {
  for (const [key, s] of Object.entries(SPECIES))
    $("species" + i).add(new Option(s.name + " (" + s.latin + ")", key));
  $("species" + i).onchange = describeSpecies;
}
describeSpecies();
$("classic").onchange = syncClassic;
$("metric").onchange = () => {
  const m = METRICS[$("metric").value];
  if (m) {
    $("target").value = m.target;
    $("target").min = m.min;
    $("target").max = m.max;
    $("basis").value = "total";
  }
  syncVictory();
};
syncVictory();
function reset(scenario = map) {
  try {
    resetWorld($("seed").value, scenario, readOptions(scenario));
  } catch (error) {
    $("setup-status").textContent = "Round not started: " + error.message;
    return false;
  }
  $("setup-status").textContent = "";
  shownGoal = null;
  $("seed").value = roundSeed;
  $("lab").hidden = !sources.length;
  syncLab();
  $("coral").disabled = colonies.length === 1;
  $("right").hidden = colonies.length === 1;
  $("azure").click();
  pointer = null;
  drag = null;
  accumulator = 0;
  lastTime = performance.now();
  updateStats();
  return true;
}
const choices = [
  [
    "food",
    "Food",
    "Paint a patch of standard food. Each load adds one to storage.",
  ],
  ["wall", "Wall", "Draw a barrier. The nest and occupied cells stay open."],
  ["erase", "Erase", "Clear terrain, food and trails. Workers stay in place."],
  ["lure", "Lure", "Draw a temporary violet attractant for searching ants."],
  ["spawn", "Spawn", "Add workers up to the colony cap."],
  ["smite", "Smite", "Remove workers inside the brush."],
  [
    "nectar",
    "Nectar",
    "Paint golden food. Workers mark the way back more often.",
  ],
  [
    "rough",
    "Rough",
    "Paint brown ground that slows workers in both directions.",
  ],
  [
    "trail",
    "Trail",
    "Paint a green recruitment trail from the nest toward food.",
  ],
  [
    "wipe",
    "Wipe",
    "Wash away local signals and traffic marks. Workers keep their memories.",
  ],
  ["remove", "Harvest", "Remove food and nectar without disturbing trails."],
  ["inspect", "Inspect", "Select a worker to follow its progress."],
  [
    "protein",
    "Protein",
    "Violet food supports larvae. Workers also need sugar from nectar or mixed food.",
  ],
];
let drag = null;
function paint(e) {
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) * W) / r.width,
    y = ((e.clientY - r.top) * H) / r.height;
  pointer = { x, y };
  if (!drag) return;
  if (remote) {
    remote.paint(x, y);
    return;
  }
  const n =
    drag.x === undefined || tool === "inspect"
      ? 1
      : Math.max(
          1,
          Math.ceil(Math.hypot(x - drag.x, y - drag.y) / (brush * 3)),
        );
  for (let k = 1; k <= n; k++)
    applyBrush(
      n === 1 ? x : drag.x + ((x - drag.x) * k) / n,
      n === 1 ? y : drag.y + ((y - drag.y) * k) / n,
    );
  drag = pointer;
}
canvas.onpointerdown = (e) => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = {};
  paint(e);
};
canvas.onpointermove = paint;
canvas.onlostpointercapture =
  canvas.onpointerup =
  canvas.onpointercancel =
    () => {
      drag = null;
    };
canvas.onpointerleave = () => {
  pointer = null;
};
const tools = document.getElementById("tools");
choices.forEach(([key, name, help], i) => {
  const b = document.createElement("button");
  b.className = "tool";
  b.dataset.tool = key;
  b.title = help;
  b.innerHTML = "<i>" + String(i + 1).padStart(2, "0") + "</i>" + name;
  b.onclick = () => {
    tool = key;
    selected = null;
    for (const t of tools.children) {
      t.classList.toggle("active", t === b);
      t.setAttribute("aria-pressed", String(t === b));
    }
    document.getElementById("guide").textContent = help;
  };
  tools.append(b);
});
tools.firstChild.click();
const rates = [0.1, 0.25, 0.5, 1, 2, 4, 8, 16];
const bar = document.getElementById("rates");
function rate(i) {
  simSpeed = rates[i];
  if (remote) remote.speed(simSpeed);
  for (const b of bar.children) {
    const active = bar.children[i] === b;
    b.classList.toggle("chosen", active);
    b.setAttribute("aria-pressed", String(active));
  }
}
rates.forEach((v, i) => {
  const b = document.createElement("button");
  b.className = "btn";
  b.textContent = v + "×";
  b.onclick = () => rate(i);
  bar.append(b);
});
rate(3);
document.getElementById("step").onclick = () => {
  if (remote) return remote.step();
  if (!paused) togglePause();
  tickSim();
  updateStats();
};
// Sliders

$("r-brush").addEventListener("input", (e) => {
  brush = +e.target.value;
  $("v-brush").textContent = brush;
});
$("r-cap").addEventListener("input", (e) => {
  if (remote) return;
  antCap = +e.target.value;
  $("v-cap").textContent = antCap;
});
$("r-decay").addEventListener("input", (e) => {
  if (remote) return remote.control({ action: "decay", value: +e.target.value });
  pheromoneDecay = +e.target.value;
  $("v-decay").textContent = pheromoneDecay.toFixed(4);
});

function targetSide(id) {
  side = id;
  $("azure").setAttribute("aria-pressed", String(!id));
  $("coral").setAttribute("aria-pressed", String(!!id));
}
$("azure").onclick = () => targetSide(0);
$("coral").onclick = () => targetSide(1);
for (let i = 0; i < 2; i++) {
  $("grade" + i).onchange = (e) => {
    if (remote) remote.feeder(i);
    else if (sources[i]) sources[i].grade = Number(e.target.value);
  };
  $("slots" + i).onchange = (e) => {
    if (remote) remote.feeder(i);
    else if (sources[i]) sources[i].limit = Number(e.target.value);
  };
}
$("swap").onclick = () => {
  if (!sources.length) return;
  if (remote) return remote.swap();
  const [a, b] = sources;
  [a.grade, b.grade] = [b.grade, a.grade];
  syncLab();
};
$("export").onclick = () => {
  if (remote) return remote.note("CSV export covers local rounds. Leave the session first.");
  const cols = [
    "seed",
    "tick",
    "seconds",
    "clashes",
    "azure_delivered",
    "azure_workers",
    "coral_delivered",
    "coral_workers",
    ...["north", "south"].flatMap((n) =>
      [
        "grade",
        "capacity",
        "in_use",
        "azure_pickups",
        "coral_pickups",
        "full",
        "declined",
      ].map((v) => n + "_" + v),
    ),
  ];
  const rows = history.slice();
  if (rows.at(-1)?.[1] === tick) rows.pop();
  const csv = [cols, ...rows, snapshot()].map((r) => r.join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "MYRMEX-feeders-" + roundSeed + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
$("shuffle").onclick = () => {
  $("seed").value = 1 + Math.floor(Math.random() * 2147483646);
};
$("new").onclick = () => {
  if (remote) return remote.note("Leave the session before starting a local round.");
  if (stored > 0) submitScore(stored);
  if (reset($("arena").value) && paused) togglePause();
};
// Buttons
$("btn-pause").addEventListener("click", togglePause);
$("btn-rain").addEventListener("click", () =>
  remote ? remote.control({ action: "rain" }) : rain(),
);
$("btn-reset").addEventListener("click", () => {
  if (remote) return remote.note("Leave the session before resetting.");
  if (stored > 0) submitScore(stored);
  reset();
});

function togglePause() {
  if (remote) return remote.toggle();
  paused = !paused;
  updateStats();
  lastTime = performance.now();
  accumulator = 0;
  $("btn-pause").textContent = paused ? "▶ Continue" : "⏸ Pause";
  $("pausedBadge").style.display = paused ? "block" : "none";
}

// Keyboard
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "SELECT" || e.target.type === "number") return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === " " && e.target.type !== "checkbox") {
    e.preventDefault();
    if (!e.repeat) togglePause();
    return;
  }
  if (e.key === ".") $("step").click();
  if (e.key === "[" || e.key === "]")
    rate(
      Math.max(
        0,
        Math.min(
          rates.length - 1,
          rates.indexOf(simSpeed) + (e.key === "]" ? 1 : -1),
        ),
      ),
    );
  if (/^[1-9]$/.test(e.key)) $("tools").children[+e.key - 1].click();
  if (e.key.toLowerCase() === "r") $("btn-reset").click();
  if (e.key.toLowerCase() === "c") $("btn-rain").click();
});

// ============================================================
//  STATS + BACKEND
// ============================================================
function updateStats() {
  labPanel();
  $("s-ants").textContent = ants.length;
  $("s-cap").textContent = antCap;
  $("s-stored").textContent = stored;
  let c = 0;
  for (let i = 0; i < ants.length; i++) if (ants[i].carrying) c++;
  $("s-carry").textContent = c;
  $("s-tick").textContent = tick;
  $("efficiency").textContent = colonies
    .filter((c) => !c.hidden)
    .map(
      (c) =>
        names[c.id] +
        " · " +
        c.born +
        " emerged · " +
        c.failed +
        " brood lost · " +
        c.losses +
        " starved · " +
        c.aged +
        " aged out · " +
        (c.predation || 0) +
        " taken by predators · " +
        c.shares +
        " food transfers · " +
        c.retreats +
        " retreats · " +
        c.denied +
        " blocked · " +
        c.rejected +
        " declined · " +
        c.ledger.lostCarried +
        " loads lost · " +
        (c.ledger.picked
          ? Math.round((100 * c.ledger.delivered) / c.ledger.picked)
          : 0) +
        "% of pickups delivered",
    )
    .join("  /  ");
  const board = remote && shownGoal ? shownGoal : scoreboard();
  const aim = board
    ? "First to " +
      board.target +
      " " +
      METRICS[board.metric].label +
      (board.metric === "ants" || board.metric === "loads"
        ? ""
        : board.basis === "total"
          ? " collected"
          : " in store")
    : "";
  $("goal").textContent =
    result ||
    aim ||
    (map === "drought" ? "Survive until tick 9000" : "Solo exploration");
  $("clashes").textContent = result
    ? (paused ? "Continue for free play" : "Free play") +
      " · " +
      contacts +
      " clashes"
    : contacts + " clashes · " + events.length + " recent";
  for (const c of colonies) {
    const el = $(c.id ? "right" : "left"),
      n = population(c);
    const eggs = c.brood.filter((e) => e.age < 6).length,
      pupae = c.brood.filter((e) => e.age >= 18).length;
    const label = c.hidden
      ? ""
      : c.sugar <= 0
        ? " · Starving"
        : c.brood.some((e) => e.age >= 6 && e.age < 18 && e.missed > 0) &&
            c.protein < 1 / 6
          ? " · Needs protein"
          : "";
    const value = board ? (board.values[c.id] ?? 0) : c.delivered;
    const text =
      names[c.id] +
      " · " +
      SPECIES[c.species].name +
      " · " +
      (board && board.basis && board.metric !== "loads" && board.metric !== "ants" ? value + " / " + board.target + " " + METRICS[board.metric].label + " · " : "") +
      c.delivered +
      " loads · " +
      n +
      (board?.metric === "ants" && !c.hidden ? " / " + board.target : "") +
      (c.hidden ? " visible workers" : " workers · ") +
      (c.hidden ? "" : ants.filter((a) => a.c === c && a.nurse).length + " nurses") +
      label;
    const detail = c.hidden
      ? "Rival stores are not visible"
      : c.sugar.toFixed(1) +
      " sugar · " +
      c.protein.toFixed(1) +
      " protein · " +
      eggs +
      " eggs · " +
      (c.brood.length - eggs - pupae) +
      " larvae · " +
      pupae +
      " pupae";
    if (el.dataset.state !== text + detail) {
      el.dataset.state = text + detail;
      el.innerHTML =
        "<b>" +
        text +
        '</b><progress max="' +
        (board ? board.target : 150) +
        '" value="' +
        value +
        '"></progress><span>' +
        detail +
        "</span>";
    }
  }
  $("clock").textContent = simSpeed + "× · " + (tick / 30).toFixed(1) + " s";
  $("measure").textContent =
    ants.filter((a) => a.trips).length +
    " experienced · " +
    ants.filter((a) => a.route.length).length +
    " retracing";
  if (tool === "inspect") {
    const a = selected;
    $("guide").textContent = a
      ? names[a.c.id] +
        " · " +
        (a.meal
          ? "Feeding"
          : a.avoid
            ? "Exploring alternatives"
            : a.nurse
              ? "Nursing"
              : a.fight
                ? "Clashing"
                : a.homing
                  ? "Returning to feed"
                  : a.search
                    ? "Searching last patch"
                    : a.retreat
                      ? "Retreating"
                      : a.assist
                        ? "Joining clash"
                        : a.wait
                          ? "Resting"
                          : a.carrying
                            ? "Returning with " + foods[a.quality]
                            : a.route.length
                              ? "Retracing route"
                              : "Searching") +
        " · age " +
        a.age +
        " s · " +
        Math.round((a.fuel / 0.72) * 100) +
        "% energy · " +
        a.trips +
        " deliveries" +
        (a.expected === undefined
          ? ""
          : " · expected sugar " + a.expected.toFixed(2)) +
        " · " +
        a.density +
        " nearby · trail " +
        sample(a.c.trail, a.x / 4, a.y / 4).toFixed(2)
      : "Click near a worker to track it and see its remaining route.";
  }
}

let scores = [];
function submitScore(score) {
  const entry = { score, ants: ants.length, tick, ts: Date.now() / 1000 };
  scores.push(entry);
  if (location.protocol === "http:")
    fetch("/api/leaderboard", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-SLAI-Myrmex": "1" },
      body: JSON.stringify(entry),
    }).catch(() => {});
  scores.sort((a, b) => b.score - a.score);
  scores = scores.slice(0, 10);
  try {
    localStorage.setItem("myrmex.top10", JSON.stringify(scores));
  } catch {}
  $("s-best").textContent = Math.max(
    scores[0].score,
    Number($("s-best").textContent),
  );
}
function loadLeaderboard() {
  try {
    scores = JSON.parse(localStorage.getItem("myrmex.top10") || "[]");
  } catch {}
  if (!Array.isArray(scores)) scores = [];
  scores = scores.filter(
    (row) => Number.isSafeInteger(row?.score) && row.score > 0,
  );
  if (location.protocol === "http:")
    fetch("/api/leaderboard")
      .then((r) => r.json())
      .then((body) => {
        const rows = body.data ?? body;
        if (rows[0]?.score > Number($("s-best").textContent))
          $("s-best").textContent = rows[0].score;
      })
      .catch(() => {});
  $("s-best").textContent = scores[0]?.score || 0;
}
const TICK_MS = 1000 / 30;
let lastPanel = 0,
  paintedTick = -1,
  dirty = true;
// Keep the frame loop responsive without repeatedly rasterising an unchanged world.
for (const name of [
  "click",
  "keydown",
  "pointermove",
  "pointerdown",
  "pointerleave",
  "input",
  "change",
  "visibilitychange",
]) {
  document.addEventListener(
    name,
    () => {
      dirty = true;
    },
    true,
  );
}
let lastTime = performance.now(),
  accumulator = 0;
document.addEventListener("visibilitychange", () => {
  lastTime = performance.now();
  accumulator = 0;
});
function loop(now) {
  const dt = Math.max(0, Math.min(150, now - lastTime));
  lastTime = now;
  if (!remote && !paused && !document.hidden) {
    accumulator += dt * simSpeed;
    const start = performance.now();
    while (
      !paused &&
      accumulator >= TICK_MS &&
      performance.now() - start < 13
    ) {
      accumulator -= TICK_MS;
      const previous = result;
      tickSim();
      if (result && !previous) togglePause();
    }
    accumulator = Math.min(accumulator, TICK_MS * 12);
  }
  if (!document.hidden && (dirty || paintedTick !== tick)) {
    render();
    paintedTick = tick;
    if (paused || now - lastPanel > 90 || dirty) {
      updateStats();
      lastPanel = now;
    }
    dirty = false;
  }
  requestAnimationFrame(loop);
}
// ---- Boot ----
reset();
loadLeaderboard();
$("hint").style.display = "none";
requestAnimationFrame(loop);
