[Home](../../README.md) / [Requirements](README.md)

# Scenario testing and dispute simulation

A scenario tests an event. Simulation explores it through opposing arguments. Both enforce [context separation](review.md#rev-006).

<a id="sim-001"></a>
### SIM-001 · M1 · draft · Simulate multiple rounds

Start Dispute Simulation from an [attack](review.md#rev-012), [hypothesis](review.md#rev-014) or clause. Select dispute, facts, assumptions, evidence and round limit. The proposed default assigns two agents to opposing parties and an independent reviewer. A human may take one side. Form opening positions independently, then exchange arguments. Share only accessible material and released statements. Keep private notes and advice separate.

**Single exchange in chat.** In [Attack My Contract](review.md#rev-012) one confirmed request uses one model to simulate both positions in sequence. Disclose this limit before sending and in the result. Show the hypothetical event and assumptions separately from the agreement's words. Follow the opponent's claim with the protected party's defence and the opponent's reply. Show what evidence could change the outcome, the effect on each side, the decisive question and a possible concession with its trade-off. Each exchange stands on its own. Do not claim independent agents, infer missing evidence, predict a ruling or invoke follow-up calls automatically.

**Acceptance.** For a payment dispute show claim, objection and reply linked to terms. Wait for human turns. Allow interruption with partial results. Never invent delivery evidence.

<a id="sim-002"></a>
### SIM-002 · M1 · draft · Assess both positions

The reviewer receives the same revision and accessible arguments. Identify strengths, vulnerabilities, disputed facts, missing evidence and potential concessions on both sides. Distinguish [balance](review.md#rev-018) from legal conclusions. Suggest amendments with consequences and replay on another revision. Report roles, actual models, completed rounds and limitations.

**Acceptance.** Cite conflicting interpretations and identify what could resolve them. Reviewer failure awards no victory. Never assign court success probabilities.

<a id="sim-003"></a>
### SIM-003 · M1 · draft · Run a scenario collection

Version scenarios with transaction type, role, applicability, variables, questions and expected contractual behaviour. Explain selection and exclusions. Ask for unknown facts. Run one, selected or all applicable scenarios. Show the [coverage map](review.md#rev-016) and individual run states. Include accessible scenarios in [workspace search](connections.md#lnk-009).

**Acceptance.** The IT services starter set covers delayed materials, silent clients, unavailable key staff, external API outage and price rises, source code requests, use of unpaid work, termination, partial performance and client insolvency. Preserve other results on individual failure. Find a scenario by a phrase from its expected behaviour in workspace search.

<a id="sim-004"></a>
### SIM-004 · M1 · draft · Turn experience into future checks

Editors describe incidents or choose saved situations. Suggest anonymised examples, desired protections, applicability and test criteria. Preview names, figures and details for removal. Owners confirm scope including all applicable future organisation contracts. Version, disable and withdraw checks.

**Acceptance.** An unpaid rework example appears on a new relevant contract without client name or dispute history. Exclude other organisations. Withdrawal stops future runs and retains prior results.

<a id="sim-005"></a>
### SIM-005 · M1 · draft · Identify affected scenarios

On save, locally assess dependencies without an LLM, including wording, negation, modal verbs, time limits, definitions, variables, schedules and [indirect links](connections.md#lnk-002). Explain impact paths. Flag gaps in coverage and offer broader checks. Immediately mark affected findings stale.

**Acceptance.** Changing may to must triggers a linked scenario without renumbering. Definition edits flag all dependants. Zoom and theme changes trigger no analysis. Preserve earlier results against their versions.

<a id="sim-006"></a>
### SIM-006 · M1 · draft · Choose manual or automatic reruns

Default to a manual action with affected count and [cost estimate](models.md#mdl-003). Enable automatic checks by project or document within organisation policy. Batch edits after a pause, deduplicate identical inputs and cancel obsolete work. Rerun enabled checks only. Require separate permission for multi-round simulations. Compare outcomes under [REV-013](review.md#rev-013).

**Acceptance.** Ten rapid edits generate no model calls in manual mode and one batch for the latest revision in automatic mode. Unknown prices or insufficient budget pause paid runs. Late results cannot clear a newer stale flag.
