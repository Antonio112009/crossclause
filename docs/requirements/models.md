[Home](../../README.md) / [Requirements](README.md)

# Models and costs

All connections follow the [external processing policy](operations.md#ops-008). Configuring a model does not authorise document transfer.

<a id="mdl-001"></a>
### MDL-001 · M1 · draft · Connect providers and discover models

Support OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama and OpenAI-compatible servers. Owners configure named endpoints and secret references, testing without contract text. Fetch connection-specific catalogues with refresh time, versions and capabilities. Allow manual identifier entry and validation where discovery is unavailable.

**First connection.** The operator supplies an optional OpenAI secret to the web service. Only an organisation owner can request an availability check for the configured model. Use a fixed HTTPS origin, send no customer text, refuse redirects and reveal no key or raw provider errors. No automated requests on page load or when permissions change. The model check conveys no grant.

With document chat enabled, approved editors can opt into an individual OpenAI request. Keep the structural assistant separate and selected by default. Only include the typed question unless the editor explicitly adds permitted saved wording from the chosen clause or the document. Show the destination, model, exact input, revision, UTF-8 body size, expected retention and maximum estimated charge before requiring a separate send action. Invalidate approval on changes to the inputs, policy, model or price. Treat wording and replies as untrusted text. Disable tools, automatic retries, provider response storage and fallback. Keep this first answer transient. Never apply it to the draft or send earlier messages.

**Connection checks.** Verify the fixed destination, authorisation, data selection, price and one-time confirmation with synthetic data and a substitute transport. Fail closed on unavailable credentials, inadequate retention allowance, revocation, malformed responses or unknown cost. A model failure must leave local checks available.

**Acceptance.** Two keys may return different catalogues. Mark stale results after failure. Keep secrets out of browsers and logs. Local connections work without cloud keys.

<a id="mdl-002"></a>
### MDL-002 · M1 · draft · Select default and task-specific models

Set an organisation-wide provider, model and version. Allow overrides for drafting, prompts, legal analysis, attacks, disputing parties, independent review, editing and translation. Show effective choices before running. Flag unknown versions behind aliases and record requested and returned identifiers.

**First task routes.** In document chat let the author select an approved task explicitly. Route questions, drafting or editing and translation to GPT-6.2 Sol. Route in-depth review to GPT-6.3 Astra. Show both routes in settings. These are model identifiers, with no guarantee of an immutable underlying snapshot. Check each model separately and never infer access to one from the other.

**Acceptance.** Changing the reviewer leaves drafting unchanged. Explain missing capabilities and offer choices. Never silently replace a retired version or local server with an external service.

<a id="mdl-003"></a>
### MDL-003 · M1 · draft · Estimate and limit spending

Estimate by step and round with currency, assumptions, tariff source and date. Set monthly organisation budgets and per-run limits. Reserve against concurrent work. Record reported input, output, cache and other billable units per call. Distinguish provider figures, tariff estimates and unknown cost. Include retries, cancellations and server-observable MCP costs.

**First organisation budget.** Express the monthly and per-run ceilings in GBP, with up to two decimal places, from £0 to £1,000,000. The run limit cannot exceed the monthly limit. Zero allows explicitly free inference only. The server supplies the upper bound in integer pence. Reject unknown costs even when a budget remains. For a single-call run, reserve before dispatch against the same UTC calendar month's spent and pending total across all projects and policy versions. Serialise competing admissions. A request ID permits one dispatch at most. Settle once against the reservation, including after revocation. A confirmed cancellation before dispatch releases the funds. Keep an uncertain charge reserved. Lowering a limit or switching off AI must never erase earlier usage.

**Acceptance.** Concurrent runs cannot reserve the same funds. Stop further calls when reservations run out. Unknown external chat charges are never zero by assumption. Block automatic paid runs without prices.

<a id="mdl-004"></a>
### MDL-004 · M1 · draft · Inspect consumption

Report period totals and authorised breakdowns by organisation, project, contract, run, task, provider, model and version. Compare estimates with available actuals and remaining budget. Separate currencies and unpriced costs.

**Acceptance.** Three-model dispute totals reconcile to individual calls. Duplicate events do not double charges. Hide restricted project data.
