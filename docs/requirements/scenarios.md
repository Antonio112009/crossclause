[Home](../../README.md) / [Requirements](README.md)

# Scenario testing and dispute simulation

A scenario tests an event. Simulation explores it through opposing arguments. Both enforce [context separation](review.md#rev-006).

<a id="sim-001"></a>
### SIM-001 · M1 · draft · Simulate multiple rounds

Start Dispute Simulation from an [attack](review.md#rev-012), [hypothesis](review.md#rev-014) or clause. Select dispute, facts, assumptions, evidence and round limit. The proposed default assigns two agents to opposing parties and an independent reviewer. A human may take one side. Form opening positions independently, then exchange arguments. Share only accessible material and released statements. Keep private notes and advice separate.

**Single exchange in chat.** In [Attack My Contract](review.md#rev-012) one confirmed request uses one model to simulate both positions in sequence. Disclose this limit before sending and in the result. Show the hypothetical event and assumptions separately from the agreement's words. Follow the opponent's claim with the protected party's defence and the opponent's reply. Show what evidence could change the outcome, the effect on each side, the decisive question and a possible concession with its trade-off. Each exchange stands on its own. Do not claim independent agents, infer missing evidence, predict a ruling or invoke follow-up calls automatically.

**Multi-round proceedings in document chat.** An editor may open Dispute Simulation directly or take a hypothetical event from an attack. Use a fresh, editable case with two distinct contractual roles, issue, shared facts, assumptions, available evidence and optional focus on a saved clause. Identify all entered material as supplied by the editor. Choose two to four rounds, one approved review model for each AI role, and optionally take either side. Keep the case private to the editor, agreement and conversation. Pin the saved revision when starting. Reopen past runs without dispatch. Reuse a setup on the current revision without copying prior arguments or the assessment.

Each round has one statement per side. Use independent requests with separate role instructions. Neither side sees the other's opening before committing its own. Only completed earlier rounds enter the next round. Ask for a response to the opposing argument, a challenge to evidence and a clear request. A human enters their own statement before the AI response and pays no model charge for their own turn. No model may speak on that person's behalf. Every AI position must cite an exact, unique passage from the numbered agreement, including the focus when set. Display role, round, actual model or human authorship, and cited passages linked to the pinned revision.

**Control and recovery.** Require the installation's separate simulation switch, document chat and current [processing permissions](operations.md#ops-008) for in-depth review, question, whole document and history. Use a single approved destination for the proceedings. The inputs include the whole numbered contract, even with a focus. Never include other chat messages, notes, private advice or unrelated documents. Before each round or assessment show each exact request, destination, model, retention, maximum charge and cumulative cost. Require fresh confirmation. Limit the entire proceeding to the approved per-run budget as well as the shared monthly budget. Settle and report costs per request, including malformed replies. Retain uncertain reservations. After an interruption, reconcile charges with the editor’s settled requests before retrying. Recover the cost alone if permission changed during dispatch. Reject replayed confirmations, competing submissions and stale terms. Never resume automatically. Allow stopping between stages and resuming an unfinished case after reloading. Preserve valid contributions after a partial failure. Retry only missing calls after a new preview. Withhold results after loss of access or a grant change.

**Acceptance.** For a payment dispute show claim, objection and reply linked to terms. Wait for human turns. Allow interruption with partial results. Never invent delivery evidence.

<a id="sim-002"></a>
### SIM-002 · M1 · draft · Assess both positions

The reviewer receives the same revision and accessible arguments. Identify strengths, vulnerabilities, disputed facts, missing evidence and potential concessions on both sides. Distinguish [balance](review.md#rev-018) from legal conclusions. Suggest amendments with consequences and replay on another revision. Report roles, actual models, completed rounds and limitations.

**Independent assessment in chat.** After all rounds, give a separate impartial model invocation the common case, pinned wording and complete released transcript. Exclude private strategy and the parties' model identities. The parties and reviewer may use the same approved model in isolated contexts. Disclose this possibility. Show the strongest supported reading, weakness and concession for each side, disputed facts, missing evidence and a reasoned assessment with checked citations. With drafting permission include a suggested amendment and its consequences. Leave the contract unchanged. Keep the result and cost with the private case. A rejected or missing assessment leaves the arguments available for inspection and a separately confirmed retry.

**Acceptance.** Cite conflicting interpretations and identify what could resolve them. Reviewer failure awards no victory. Never assign court success probabilities. Reject explicit percentage forecasts in English and Russian assessments while preserving contractual rates and verbatim quotations.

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
