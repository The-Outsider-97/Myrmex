// Checkpoints and comparisons everywhere; SLAI sessions only when the SLAI host served this page.
const hostedPage = document.documentElement.dataset.host === "slai";

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", "X-SLAI-Myrmex": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const reply = await response.json();
  if (!reply.ok) throw new Error(reply.error?.message || "Request failed");
  return reply.data;
}
function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const note = (id, text) => {
  $(id).textContent = text;
};

// ---- Checkpoints ----
$("save-game").onclick = async () => {
  try {
    const data = remote ? await api("GET", `/api/sessions/${remote.id}/save`) : checkpoint();
    download(`MYRMEX-${map}-${tick}.json`, data);
    note("save-status", `Saved tick ${tick}.`);
  } catch (error) {
    note("save-status", error.message);
  }
};
$("load-game").onclick = () => $("load-file").click();
$("load-file").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    if (file.size > 4 * 1024 * 1024) throw new Error("That file is too large to be a save.");
    const data = JSON.parse(await file.text());
    if (data.format === "myrmex-save") {
      if (!hostedPage) throw new Error("This save belongs to an SLAI session.");
      await openSession(await api("POST", "/api/load", data));
    } else {
      if (remote) throw new Error("Leave the session before loading a local checkpoint.");
      restore(data);
      if (!paused) togglePause();
      $("seed").value = roundSeed;
      $("arena").value = map;
      writeOptions(config);
      $("lab").hidden = !sources.length;
      syncLab();
      $("coral").disabled = colonies.length === 1;
      $("right").hidden = colonies.length === 1;
      $("r-cap").value = antCap;
      $("v-cap").textContent = antCap;
      updateStats();
    }
    dirty = true;
    note("save-status", `Loaded tick ${tick}.`);
  } catch (error) {
    note("save-status", "Not loaded: " + error.message);
  }
};

// ---- Side-by-side seeded comparison ----
const describe = (seed, o) =>
  `Seed ${seed}: ` +
  o.colonies
    .map((c) => `${names[c.id]} ${c.delivered} loads, ${c.workers} workers, ${c.starvation} starved`)
    .join("; ") +
  (o.result ? ` (${o.result})` : "");
$("compare").onclick = async () => {
  const seeds = [Number($("seed").value), Number($("compare-seed").value)];
  const ticks = Number($("compare-ticks").value);
  const scenario = $("arena").value;
  if (!seeds.every((s) => Number.isInteger(s) && s > 0 && s < 2147483647) || !(ticks >= 30 && ticks <= 18000))
    return note("compare-out", "Enter valid seeds and 30 to 18000 ticks.");
  note("compare-out", "Running…");
  await new Promise((done) => setTimeout(done, 30));
  let options;
  try {
    options = readOptions(scenario);
    roundOptions(options, scenario);
  } catch (error) {
    return note("compare-out", error.message);
  }
  // Runs in this world, then puts the current round back exactly as it was.
  const held = remote ? null : checkpoint();
  try {
    let lines;
    if (hostedPage) {
      const runs = await api("POST", "/api/experiments", { runs: seeds.map((seed) => ({ scenario, seed, ticks, options })) });
      lines = runs.map((r) => describe(r.seed, r.observe));
    } else {
      lines = seeds.map((seed) => {
        resetWorld(seed, scenario, options);
        for (let i = 0; i < ticks; i++) tickSim();
        return describe(seed, observe());
      });
    }
    note("compare-out", lines.join(" | "));
  } catch (error) {
    note("compare-out", error.message);
  } finally {
    if (held && !hostedPage) {
      restore(held);
      syncLab();
    }
    dirty = true;
  }
};

// ---- SLAI sessions ----
let timer = 0,
  polling = false,
  paintAt = 0,
  orderKey = "";
function session(state) {
  note(
    "session-status",
    `${state.mode.replaceAll("_", " ")} · ${state.status} · tick ${state.tick} · ` +
      `${state.counters.applied} applied, ${state.counters.rejected} rejected, ` +
      `${state.counters.dropped} dropped, ${state.counters.failed} failed` +
      (state.latencyMs.median === null ? "" : ` · decision ${state.latencyMs.median} ms`) +
      (state.error ? ` · ${state.error.message}` : ""),
  );
  paused = state.status !== "running";
  $("btn-pause").textContent = paused ? "▶ Continue" : "⏸ Pause";
  $("pausedBadge").style.display = paused ? "block" : "none";
  $("recover").disabled = state.status !== "failed";
  const list = $("history");
  list.replaceChildren(
    ...state.history
      .slice()
      .reverse()
      .map((h) => {
        const item = document.createElement("li");
        item.textContent = `${h.tick} ${names[h.colony]} ${h.status}: ${h.summary}`;
        return item;
      }),
  );
  const advice = Object.entries(state.advice);
  if ($("advice").dataset.key !== JSON.stringify(advice)) {
    $("advice").dataset.key = JSON.stringify(advice);
    $("advice").replaceChildren(
      ...advice.map(([colony, summary]) => {
        const button = document.createElement("button");
        button.className = "btn";
        button.textContent = `Apply for ${names[colony]}: ${summary}`;
        button.onclick = () => remote.control({ action: "apply", colony: Number(colony) });
        return button;
      }),
    );
  }
}
async function orders(state) {
  const human = state.mode === "human_vs_slai";
  $("orders").hidden = !human;
  if (!human) return;
  const seen = await api("GET", `/api/sessions/${state.id}/observation?colony=0`);
  if (!remote) return;
  remote.seen = seen;
  const key = seen.sites.map((s) => s.id).join();
  if (key === orderKey) return;
  orderKey = key;
  const kept = new Map([...$("order-sites").querySelectorAll("input")].map((i) => [i.dataset.site, i.value]));
  $("order-sites").replaceChildren(
    ...seen.sites.map((s) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      Object.assign(input, { type: "number", min: 0, max: 80, step: 10, value: kept.get(String(s.id)) ?? 0 });
      input.dataset.site = s.id;
      label.append(`Site ${s.id}: ${foods[s.kind]} % of idle workers `, input);
      return label;
    }),
  );
}
async function poll() {
  if (!remote || polling) return;
  polling = true;
  const id = remote.id;
  try {
    const state = await api("GET", `/api/sessions/${id}`);
    if (!remote || remote.id !== id) return;
    remote.state = state;
    session(state);
    if (state.status !== "failed") {
      const data = await api("GET", `/api/sessions/${id}/view`);
      if (!remote || remote.id !== id) return;
      showView(data.view);
      $("lab").hidden = !sources.length;
      render();
      updateStats();
      await orders(data.session);
    }
  } catch (error) {
    note("session-status", "Connection lost, retrying: " + error.message);
  } finally {
    polling = false;
  }
}
async function openSession(state) {
  await closeSession(false);
  const controls = (action) => api("POST", `/api/sessions/${state.id}/control`, action);
  const report = (promise) =>
    promise.then(session).catch((error) => note("advice", error.message));
  remote = {
    id: state.id,
    state,
    control: (action) => report(controls(action)),
    toggle: () => report(controls({ action: paused ? "resume" : "pause" })),
    step: () => report(controls({ action: "step" })),
    speed: (value) => report(controls({ action: "speed", value })),
    paint: (x, y) => {
      if (tool === "inspect" || performance.now() - paintAt < 80) return;
      paintAt = performance.now();
      report(
        controls({
          action: "paint",
          tool,
          x: Math.max(0, Math.min(W - 1, x)),
          y: Math.max(0, Math.min(H - 1, y)),
          radius: brush,
          colony: side,
        }),
      );
    },
    feeder: (id) =>
      report(controls({ action: "feeder", id, grade: Number($("grade" + id).value), limit: Number($("slots" + id).value) })),
    swap: async () => {
      const [a, b] = [0, 1].map((id) => ({ grade: Number($("grade" + id).value), limit: Number($("slots" + id).value) }));
      $("grade0").value = b.grade;
      $("grade1").value = a.grade;
      await controls({ action: "feeder", id: 0, grade: b.grade, limit: a.limit });
      report(controls({ action: "feeder", id: 1, grade: a.grade, limit: b.limit }));
    },
    note: (text) => note("advice", text),
  };
  orderKey = "";
  for (const id of ["session-leave", "verify-replay", "inspect-go"]) $(id).disabled = false;
  $("seed").value = state.seed;
  $("arena").value = state.scenario;
  writeOptions(state.options);
  $("coral").disabled = !["duel", "pass", "lab"].includes(state.scenario);
  $("right").hidden = $("coral").disabled;
  session(state);
  await poll();
  timer = setInterval(poll, 150);
}
async function closeSession(restart = true) {
  if (!remote) return;
  const id = remote.id;
  clearInterval(timer);
  remote = null;
  for (const key of ["session-leave", "verify-replay", "inspect-go", "recover"]) $(key).disabled = true;
  $("orders").hidden = true;
  $("advice").replaceChildren();
  $("history").replaceChildren();
  note("session-status", "Independent play: no controller is attached.");
  if (restart) {
    paused = false;
    $("btn-pause").textContent = "⏸ Pause";
    $("pausedBadge").style.display = "none";
    map = $("arena").value;
    reset();
  }
  await api("DELETE", `/api/sessions/${id}`).catch(() => {});
}
if (hostedPage) {
  $("slai").hidden = false;
  api("GET", "/api/agents")
    .then((data) => {
      $("agents").replaceChildren(
        ...data.agents.map((a) => {
          const item = document.createElement("li");
          item.textContent = `${a.label}: ${a.available ? "ready" : "unavailable (" + a.reason + ")"}`;
          return item;
        }),
      );
    })
    .catch((error) => note("session-status", error.message));
  $("session-start").onclick = async () => {
    note("session-status", "Starting…");
    try {
      await openSession(
        await api("POST", "/api/sessions", {
          mode: $("mode").value,
          scenario: $("arena").value,
          seed: Number($("seed").value),
          antCap: Number($("r-cap").value),
          options: readOptions($("arena").value),
        }),
      );
      remote.speed(simSpeed);
    } catch (error) {
      note("session-status", "Not started: " + error.message);
    }
  };
  $("session-leave").onclick = () => closeSession();
  $("recover").onclick = () => remote?.control({ action: "recover" });
  $("verify-replay").onclick = async () => {
    try {
      const out = await api("POST", `/api/sessions/${remote.id}/replay`, {});
      note("advice", `Replay of ${out.events} recorded decisions at tick ${out.tick}: ${out.matches ? "identical" : "DIFFERENT"} (${out.hash}).`);
    } catch (error) {
      note("advice", error.message);
    }
  };
  $("inspect-go").onclick = async () => {
    try {
      if (!paused) await api("POST", `/api/sessions/${remote.id}/control`, { action: "pause" });
      const out = await api("POST", `/api/sessions/${remote.id}/replay`, { tick: Number($("inspect-tick").value) });
      clearInterval(timer);
      showView(out.view);
      render();
      updateStats();
      note("advice", `Showing tick ${out.tick} from replay. Continue or step to return to the live world.`);
      timer = setTimeout(() => (timer = setInterval(poll, 150)), 6000);
    } catch (error) {
      note("advice", error.message);
    }
  };
  $("order-send").onclick = async () => {
    const inputs = [...$("order-sites").querySelectorAll("input")];
    const shares = inputs
      .map((i) => ({ site: Number(i.dataset.site), share: Number(i.value) / 100 }))
      .filter((s) => s.share > 0);
    if (!remote?.seen) return;
    try {
      const state = await api("POST", `/api/sessions/${remote.id}/commands`, {
        sessionId: remote.id,
        episode: remote.state.episode,
        colony: 0,
        observationTick: remote.seen.tick,
        expires: remote.seen.tick + 600,
        actionId: crypto.randomUUID(),
        shares,
      });
      session(state);
    } catch (error) {
      note("advice", "Order refused: " + error.message);
    }
  };
}
