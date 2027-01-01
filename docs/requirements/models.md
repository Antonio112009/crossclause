[Home](../../README.md) / [Requirements](README.md)

# Models and costs

All connections follow the [external processing policy](operations.md#ops-008). Configuring a model does not authorise document transfer.

<a id="mdl-001"></a>
### MDL-001 · M1 · draft · Connect providers and discover models

Support OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama and OpenAI-compatible servers. Owners configure named endpoints and secret references, testing without contract text. Fetch connection-specific catalogues with refresh time, versions and capabilities. Allow manual identifier entry and validation where discovery is unavailable.

**First connection.** The operator supplies an optional OpenAI secret to the web service. Only an organisation owner can request an availability check for the configured model. Use a fixed HTTPS origin, send no customer text, refuse redirects and reveal no key or raw provider errors. No automated requests on page load or when permissions change. The model check conveys no grant.

With document chat enabled, approved editors can opt into an individual OpenAI request. Keep the structural assistant separate and selected by default. Only include the typed question unless the editor explicitly adds permitted saved wording or [conversation context](assistant.md#ast-005). Show the destination, model, exact input, revision, UTF-8 body size, expected retention and maximum estimated charge before requiring a separate send action. Invalidate approval on changes to the inputs, policy, model or price. Treat wording and replies as untrusted text. Disable tools, automatic retries, provider response storage and fallback. Save completed exchanges privately under the selected document conversation.

**Clause context.** Apply [explicit references](assistant.md#ast-006) to the model composer. Choosing the saved clause in the context selector or pressing **Attach** binds that clause and revision to the current conversation draft. Opening a tool, including agent edits or legal research, does not give it the focused clause. When a tool needs one, ask for an attachment before lookup or preview. Never switch to whole-document scope to replace a missing clause. A local attachment stays local. Show the chosen number, heading and saved revision. Keep the choice through navigation. Removing or replacing it cancels any pending approval. After a new revision, require a fresh choice before using its wording. Clear the one-off choice after an answer.

**Saved wording.** For an ordinary clause question, compare the latest revision seen by the author with the server before preview and dispatch. If the author has yet to see a newer save, refuse the request and ask them to check the latest revision. Using a historical clause requires an explicit [choice for this question](assistant.md#ast-006) against the latest revision. Without that choice, the selected revision must itself be current. Edits and research still require current wording.

Bind approval to both the selected revision and the agreement version current at preview. At admission, check that the latter is still current before reserving funds. A colleague's intervening save invalidates approval even if the browser has yet to receive the update. Restoring identical wording does not restore an earlier choice or approval.

**All saved clauses** means the latest saved agreement. While local changes are pending, keep the question and suspend preview and sending for this choice. Leave question-only chat available. If the preview expires or a newer revision arrives, prompt the editor to check the latest wording and preview again. Never substitute new text under an earlier approval. Keep [prospective rechecks](assistant.md#ast-004) bound to the exact proposed result.

**Connection checks.** Verify the fixed destination, authorisation, data selection, price and one-time confirmation with synthetic data and a substitute transport. Choose clause 1, navigate to 3, preview and confirm that only 1 is sent. Repeat with another conversation, a changed saved revision and an explicit replacement. For one clause and for all clauses, save in another session between preview and approval and again immediately before admission. Verify no request, charge, reservation or turn. Confirm that a new preview includes the updated wording. Fail closed on unavailable credentials, inadequate retention allowance, revocation, malformed responses or unknown cost. A model failure must leave local checks available.

**Acceptance.** Two keys may return different catalogues. Mark stale results after failure. Keep secrets out of browsers and logs. Local connections work without cloud keys.

<a id="mdl-002"></a>
### MDL-002 · M1 · draft · Select default and task-specific models

Set an organisation-wide provider, model and version. Allow overrides for drafting, prompts, legal analysis, attacks, disputing parties, independent review, editing and translation. Show effective choices before running. Flag unknown versions behind aliases and record requested and returned identifiers.

**Document chat routes.** Owners set a model and reasoning depth for the organisation and may override either for questions, drafting or editing, translation and in-depth review. Each task can return to the default. In chat, show the effective provider, model and depth. Let the editor choose an approved alternative for an individual request and reset to the task settings. No change may grant access to another project, provider, field or task. Use the selected route for pricing, preview and dispatch. Existing grants use GPT-6.2 Sol with GPT-6.3 Astra for in-depth review and provider-defined depth until changed. Model identifiers do not guarantee an immutable underlying snapshot. Check each model separately. Restrict choices to the priced catalogue. Version routes with the grant. Reject stale confirmations, unknown routes and unsupported depth settings. A routing change cannot alter earlier answers or charges.

**Additional connections.** Operators can register named models at trusted HTTPS endpoints implementing the OpenAI-compatible Chat Completions interface. Include a model identifier, secret reference, token prices, retention and reasoning capability. Require explicit owner approval before offering a connection alongside OpenAI or independently. Bind approval to the configured destination, capabilities and rates. Keep credentials and editable URLs out of chat. Restrict prior exchanges to the same destination. Never switch provider automatically. Record the actual destination label, model and reasoning setting in history and metering.

**Auto.** Default new task settings to automatic selection within the chosen destination once the owner has approved a pool. Preserve existing fixed choices. Owners can restrict the pool by task and role to specific models, versions and reasoning depths. Resolve Auto locally before preview. Never send a prompt to another service to choose a model. Filter the priced catalogue by the current grant, data scope, retention, capabilities, input size and active limits. Prefer the owner's priority for the task, then the lowest estimated charge among equally suitable options. Use a stable identifier to break ties. If none qualify, explain the restriction and offer a local check where available.

Show the suggested model, depth and reason alongside the estimate. Allow an eligible manual choice for this call and a return to Auto. Bind the concrete choice, pool revision and tariff to approval. If it becomes unavailable, pause for a new choice and preview. Record the selection method, reason and actual route with the request. Allow separate choices for author, challenger and reviewer. Keep their inputs independent where the task requires it and disclose reuse of the same model. Selecting Auto alone never starts extra calls.

**Acceptance.** Changing the reviewer leaves drafting unchanged. Explain missing capabilities and offer choices. Never silently replace a retired version or local server with an external service. Exclude a cheaper model that lacks permission for the selected data. Remove the chosen model after preview and verify that nothing is sent.

<a id="mdl-003"></a>
### MDL-003 · M1 · draft · Estimate and limit spending

Estimate by step and round with currency, assumptions, tariff source and date. Set monthly organisation budgets and per-run limits. Reserve against concurrent work. Record reported input, output, cache and other billable units per call. Distinguish provider figures, tariff estimates and unknown cost. Include retries, cancellations and server-observable MCP costs.

**Organisation policy.** Keep hard limits by default and preserve existing ceilings. For each of the monthly and per-run controls, only the owner may explicitly select a hard limit, a warning threshold or no limit. Explain which limits will still apply and warn when total spending will be uncapped. Missing or invalid settings never lift a ceiling. A warning alerts the owner via the [Notification Centre](collaboration.md#col-005) on crossing the threshold and allows work to continue subject to every remaining hard limit. Choosing “No limit” needs no amount and never changes data permissions, [delegation](assistant.md#ast-001) or confirmation requirements.

Express amounts in GBP, with up to two decimal places, from £0 to £1,000,000. Where both ceilings apply, the run limit cannot exceed the monthly limit. A hard limit of zero allows explicitly free inference only. Require a known upper bound in integer pence for every call, even without ceilings. Reserve before dispatch against the whole run and the same UTC calendar month's spent and pending total across all projects and policy versions. Serialise competing admissions. A request ID permits one dispatch at most. Settle once against the reservation, including after revocation. A confirmed cancellation before dispatch releases the funds. Keep an uncertain charge reserved. Lowering a limit or switching off AI must never erase earlier usage.

**Acceptance.** Concurrent runs cannot reserve the same funds. Stop further calls when reservations run out. Unknown external chat charges are never zero by assumption. Block automatic paid runs without prices.

<a id="mdl-004"></a>
### MDL-004 · M1 · draft · Inspect consumption

Report period totals and authorised breakdowns by organisation, project, contract, run, task, provider, model and version. Compare estimates with available actuals and remaining budget. Separate currencies and unpriced costs.

**During a run.** Show the initiator the costs of their own run in chat. Update at each reservation, release and settlement with the time of the last update. Separate settled charges, pending reservations and the forecast for remaining steps. Move each call between these groups without counting it twice. Label estimates and missing provider figures. Show the applicable run limit, warning or “No limit” alongside Stop. Never imply continuous provider billing data when only an estimate is available.

**Owner report.** Open spending from AI permissions. Select a UTC month, see its totals and the current month's remaining allowance where capped, and narrow the breakdown by project, contract, model, task and settlement status. Show grouped counts, input, cached input and output tokens, estimated GBP charges and outstanding reservations. Page through individual calls with their time, request ID, task, provider, requested and returned model identifiers, request size, conversion rate and ceiling. Treat cached input as a subset. Distinguish unknown usage from zero and an internal estimate from an invoice. Reconcile unfiltered totals with the organisation ledger, including calls made before detailed metering. Keep outstanding calls visible if delivery or cost is uncertain.

Never read conversation text for this report. Retain cost records across policy changes, withdrawal and project deletion. Suppress names and links for inaccessible or removed records, including a newly created project reusing an old identifier. Do not grant editors access to the organisation report. Repeated settlement cannot change the original usage. Exercise a mixed-model month, an empty month, filters, unauthorised access, withdrawal and uncertain delivery.

**Acceptance.** Three-model dispute totals reconcile to individual calls. Duplicate events do not double charges. Hide restricted project data.
