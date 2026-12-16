[Home](../../README.md) / [Requirements](README.md)

# Models and costs

All connections follow the [external processing policy](operations.md#ops-008). Configuring a model does not authorise document transfer.

<a id="mdl-001"></a>
### MDL-001 · M1 · draft · Connect providers and discover models

Support OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama and OpenAI-compatible servers. Owners configure named endpoints and secret references, testing without contract text. Fetch connection-specific catalogues with refresh time, versions and capabilities. Allow manual identifier entry and validation where discovery is unavailable.

**Acceptance.** Two keys may return different catalogues. Mark stale results after failure. Keep secrets out of browsers and logs. Local connections work without cloud keys.

<a id="mdl-002"></a>
### MDL-002 · M1 · draft · Select default and task-specific models

Set an organisation-wide provider, model and version. Allow overrides for drafting, prompts, legal analysis, attacks, disputing parties, independent review, editing and translation. Show effective choices before running. Flag unknown versions behind aliases and record requested and returned identifiers.

**Acceptance.** Changing the reviewer leaves drafting unchanged. Explain missing capabilities and offer choices. Never silently replace a retired version or local server with an external service.

<a id="mdl-003"></a>
### MDL-003 · M1 · draft · Estimate and limit spending

Estimate by step and round with currency, assumptions, tariff source and date. Set monthly organisation budgets and per-run limits. Reserve against concurrent work. Record reported input, output, cache and other billable units per call. Distinguish provider figures, tariff estimates and unknown cost. Include retries, cancellations and server-observable MCP costs.

**Acceptance.** Concurrent runs cannot reserve the same funds. Stop further calls when reservations run out. Unknown external chat charges are never zero by assumption. Block automatic paid runs without prices.

<a id="mdl-004"></a>
### MDL-004 · M1 · draft · Inspect consumption

Report period totals and authorised breakdowns by organisation, project, contract, run, task, provider, model and version. Compare estimates with available actuals and remaining budget. Separate currencies and unpriced costs.

**Acceptance.** Three-model dispute totals reconcile to individual calls. Duplicate events do not double charges. Hide restricted project data.
