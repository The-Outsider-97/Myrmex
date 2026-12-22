"""Colony controllers backed by real SLAI agents. There is no heuristic stand-in for a missing one."""
from __future__ import annotations

from applications.tools.agents import AgentHub, AgentSpec

from ..utils.myrmex_errors import ActionError, AgentUnavailable, ObservationError

SPECS = (
    AgentSpec("spatial", "Spatial Agent", "spatial_agent", "SpatialAgent", "measures remembered routes and rival contacts"),
    AgentSpec("optimization", "Optimization Agent", "optimization_agent", "OptimizationAgent", "splits workers across known sites"),
)
GOVERNANCE = AgentSpec("governance", "Governance Agent", "governance_agent", "GovernanceAgent", "authorises directives")
KINDS = ("mixed food", "nectar", "protein")


class SlaiController:
    """One colony's own agents and shared memory, so two controllers never share state."""

    def __init__(self, settings, hub=None):
        self.settings = settings
        specs = SPECS + ((GOVERNANCE,) if settings["governance"] == "required" else ())
        self.hub = hub or AgentHub(specs)

    def readiness(self):
        return self.hub.status()

    def require_ready(self):
        missing = [row for row in self.readiness() if not row["available"]]
        if missing:
            raise AgentUnavailable(
                f"SLAI {missing[0]['label']} is not available",
                context={"reason": missing[0].get("reason")},
                hint="Run Myrmex with SLAI's own Python environment and check it with --check.",
            )

    def _ask(self, key, payload, evidence):
        agent = self.hub.require(key)
        with self.hub.timed(self.hub.specs[key].label, str(payload.get("operation", "solve"))) as call:
            answer = agent.perform_task(payload)
            good = isinstance(answer, dict) and answer.get("status") in ("ok", "success")
            call["ok"], call["request_id"] = good, answer.get("request_id") if good else None
        if not good:
            raise AgentUnavailable(f"The {self.hub.specs[key].label} returned no result")
        evidence.append({"agent": self.hub.specs[key].label, "requestId": answer.get("request_id")})
        return answer

    def _distance(self, a, b, evidence):
        answer = self._ask("spatial", {"operation": "distance", "source": [a[0], a[1], 0], "target": [b[0], b[1], 0]}, evidence)
        return float(answer["result"]["distance"])

    def decide(self, observation):
        """``{shares, summary, evidence}`` for one colony, from that colony's observation only."""
        if not isinstance(observation, dict) or observation.get("version") != 1:
            raise ObservationError("Unsupported observation")
        sites, evidence = observation["sites"], []
        if not sites:
            return {"shares": [], "summary": "No discoveries yet: workers keep exploring.", "evidence": []}
        need_sugar = observation["self"]["sugar"] < 20
        values, lengths, risky = {}, {}, set()
        for site in sites:
            route = site["route"] or [[site["x"], site["y"]]]
            step = max(1, len(route) // 6)
            points = [observation["nest"], *route[::-1][::step], [site["x"], site["y"]]]
            lengths[site["id"]] = sum(self._distance(a, b, evidence[:0]) for a, b in zip(points, points[1:]))
            if any(self._distance((site["x"], site["y"]), (c["x"], c["y"]), evidence[:0]) < 60
                   for c in observation["contacts"][-4:]):
                risky.add(site["id"])
            if site["kind"] == 2:
                need = 2.0 if observation["self"]["needsProtein"] else 0.2
            else:
                need = 2.0 if need_sugar else 1.0
            values[site["id"]] = (need * min(site["strength"], 5.0) / 5.0 / (1 + lengths[site["id"]] / 400)
                                  * (0.6 if site["id"] in risky else 1.0))
        evidence.append({"agent": "Spatial Agent", "measured": {str(k): round(v) for k, v in lengths.items()}})
        names = {f"s{site['id']}": site for site in sites}
        cap = self.settings["max_share_per_site"]
        answer = self._ask("optimization", {"publish": False, "problem": {
            "name": "myrmex_recruitment", "problem_class": "lp",
            "variables": [{"name": n, "type": "real", "lower": 0, "upper": cap} for n in names],
            "objectives": [{"name": "return", "sense": "maximize",
                            "linear": {n: values[s["id"]] for n, s in names.items()}}],
            "constraints": [{"name": "workforce", "sense": "<=", "rhs": 1.0 - self.settings["exploration_floor"],
                             "linear": {n: 1.0 for n in names}}],
        }}, evidence)
        solution = answer["solution"]
        if not solution.get("success"):
            raise ActionError("The Optimization Agent found no feasible allocation")
        shares = []
        for name, site in names.items():
            share = min(cap, max(0.0, float(solution["decision_variables"][name])))
            if share > 0.005:
                shares.append({"site": site["id"], "share": round(share, 3)})
        shares.sort(key=lambda s: -s["share"])
        total = sum(s["share"] for s in shares)
        if total > 1:
            raise ActionError("The allocation exceeds the workforce")
        parts = [f"{s['share']:.0%} to {KINDS[names['s%d' % s['site']]['kind']]} site {s['site']} "
                 f"({lengths[s['site']]:.0f} px{', near a clash' if s['site'] in risky else ''})" for s in shares]
        return {"shares": shares, "evidence": evidence,
                "summary": ("Recruit " + ", ".join(parts) + "." if parts else "Hold: no site is worth recruiting to.")}

    def authorise(self, session_id, colony):
        """``None`` when allowed, else the reason. Only consulted when governance is required."""
        if self.settings["governance"] != "required":
            return None
        from src.agents.governance.processing_context import DataClass, Operation, ProcessingContext

        context = ProcessingContext(
            operation=Operation.EXECUTE, purpose="game colony recruitment priority", data_class=DataClass.NON_PERSONAL,
            capability="myrmex.colony_directive", resource=f"myrmex:{session_id}:{colony}")
        decision = self.hub.require("governance").authorize(context)
        outcome = getattr(decision.decision, "value", str(decision.decision))
        if outcome in ("ALLOW", "ALLOW_WITH_CONTROLS"):
            return None
        rules = [r.rule_id for r in getattr(decision, "results", ()) if "ALLOW" not in str(r.decision)]
        return f"Governance {outcome}: {', '.join(rules) or 'no rule given'}"
