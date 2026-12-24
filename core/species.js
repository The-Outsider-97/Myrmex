// Ant types and round options. Trait values are game choices; docs/RESEARCH.md says what each leans on.
const SPECIES = {
  lasius: {
    name: "Black garden ant", latin: "Lasius niger",
    speed: 1, life: 1, combat: 1, sugar: 1, protein: 1, deposit: 1, persist: 1, memory: 0.97, upkeep: 1, brood: 1, heat: 0.75,
    strength: "Balanced, with quality-tuned recruitment trails", weakness: "No special edge; forgets sites soonest after the fire ant and slows in heat",
  },
  solenopsis: {
    name: "Fire ant", latin: "Solenopsis invicta",
    speed: 1.01, life: 0.75, combat: 1.35, sugar: 1, protein: 1.1, deposit: 1.3, persist: 1, memory: 0.96, upkeep: 1.1, brood: 0.85, heat: 0.9,
    strength: "Best fighter, strong trails, cheaper brood, copes with heat", weakness: "Short-lived, hungrier, forgets sites soonest",
  },
  messor: {
    name: "Harvester ant", latin: "Messor barbarus",
    speed: 1.03, life: 1, combat: 0.8, sugar: 1.1, protein: 1.75, deposit: 1, persist: 0.6, memory: 0.99, upkeep: 0.85, brood: 1, heat: 0.9,
    strength: "Gets much more from solid food, thrifty, long-lasting trails", weakness: "Weakest fighter",
  },
  formica: {
    name: "Wood ant", latin: "Formica rufa",
    speed: 1.0, life: 1.15, combat: 1.1, sugar: 0.85, protein: 1, deposit: 0.5, persist: 1.2, memory: 0.995, upkeep: 1.3, brood: 1.3, heat: 0.7,
    strength: "Longest-lived, remembers sites longest, good fighter", weakness: "Faint, short-lived trails; costly to feed and raise; slows most in heat",
  },
};
const METRICS = {
  ants: { label: "living workers", target: 70, min: 40, max: 1000 },
  loads: { label: "food loads", target: 150, min: 1, max: 100000 },
  sugar: { label: "sugar", target: 500, min: 1, max: 100000 },
  protein: { label: "protein", target: 300, min: 1, max: 100000 },
};
const RULES = 2;
const DEFAULT_LIFE = 1.2; // +20 % on natural worker lifespan from rules 2 on

// Returns a complete, validated option set. Throws on anything unknown.
function roundOptions(options, scenario) {
  const o = options || {};
  const known = ["rules", "species", "brain", "victory", "size", "weather", "predators", "growth"];
  for (const key of Object.keys(o))
    if (!known.includes(key)) throw new RangeError("Unknown round option: " + key);
  const rules = o.rules ?? RULES;
  if (rules !== 1 && rules !== 2) throw new RangeError("Unknown rules version");
  const pair = (value, fallback, ok, what) => {
    const v = value ?? [fallback, fallback];
    if (!Array.isArray(v) || v.length !== 2 || !v.every(ok)) throw new RangeError("Invalid " + what);
    return [v[0], v[1]];
  };
  const species = pair(o.species, "lasius", (s) => Object.hasOwn(SPECIES, s), "ant type");
  const brain = pair(o.brain, rules, (b) => b === 1 || b === 2, "behaviour version");
  const size = o.size ?? "standard";
  if (size !== "standard" && size !== "large") throw new RangeError("Unknown map size");
  if (size === "large" && scenario === "lab") throw new RangeError("Feeder Lab has one size");
  const flags = {};
  for (const key of ["weather", "predators", "growth"]) {
    flags[key] = o[key] ?? false;
    if (typeof flags[key] !== "boolean") throw new RangeError("Invalid " + key);
  }
  let victory = null;
  if (o.victory != null) {
    const { metric, target, basis } = o.victory;
    if (!Object.hasOwn(METRICS, metric)) throw new RangeError("Unknown victory metric");
    const m = METRICS[metric];
    if (!Number.isInteger(target) || target < m.min || target > m.max)
      throw new RangeError(`Target for ${m.label} must be a whole number from ${m.min} to ${m.max}`);
    const stock = metric === "ants" ? "current" : basis ?? "total";
    if (stock !== "total" && stock !== "current") throw new RangeError("Invalid victory basis");
    if (metric === "loads" && stock !== "total") throw new RangeError("Loads are always cumulative");
    victory = { metric, target, basis: stock };
  }
  if (rules === 1 && (species.some((s) => s !== "lasius") || brain.includes(2) || size !== "standard" || Object.values(flags).includes(true)))
    throw new RangeError("Classic rules have no ant types or living-world options");
  return { rules, species, brain, size, ...flags, victory };
}
