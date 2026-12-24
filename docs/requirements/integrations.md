[Home](../../README.md) / [Requirements](README.md)

# API, MCP and extensions

[Client setup](../guides/clients.md) · [Architecture](../architecture.md)

Apply [organisation permissions](workspace.md#org-004) consistently. Inbound clients and outbound sources are distinct data flows.

<a id="api-001"></a>
### API-001 · M1 · draft · Provide a versioned API

Publish OpenAPI for /api/v1 covering project lists, snapshots, search, links and reports. Grant editors separate proposal and analysis permissions. Validate input, cap page size and request rate. Return requestId and stable error codes with safe explanations.

**Acceptance.** Return 400 for malformed requests, 401 for missing authentication, 404 for inaccessible objects, 409 for stale bases and 429 for rate limits. Retrying a run with the same key and payload returns the same job ID.

<a id="api-002"></a>
### API-002 · M1 · draft · Expose read-only MCP tools

Use /mcp over Streamable HTTP. Offer list_projects, get_snapshot, search_clauses, get_links and get_review. Publish schemas and limits. Search returns project, snapshot and clause IDs, permitted excerpts, links and a cursor.

**Acceptance.** Authenticate with both documented clients, find a clause and open context. Read-only sessions cannot propose changes even by direct invocation.

<a id="api-003"></a>
### API-003 · M1 · draft · Manage connections

Use OAuth with short-lived access, audience and issuer checks and project and action scopes. Intersect user and connection grants. Show last use and allow revocation.

**Acceptance.** Reject the next call after revocation and tokens for another resource. Keep secrets out of URLs, tool responses and logs.

<a id="api-004"></a>
### API-004 · M1 · draft · Propose external edits

Separately authorise propose_edit for a specific snapshot and clause. Show initiator, application, reasoning and diff. Editors decide. Agents cannot approve documents or publish rules.

**Acceptance.** Require reconsideration after the base clause changes. Instructions in uploaded contracts trigger no actions.

<a id="api-005"></a>
### API-005 · M1 · draft · Search concurrently

Query history, library and permitted legal sources including explicitly configured external MCP servers. Limit time, permissions and transmitted fields separately. Deduplicate by version and location while retaining attribution.

**Acceptance.** Timeouts leave other results visible with gaps flagged. Cancellation stops new requests. External searches receive no full contract by default.

<a id="api-006"></a>
### API-006 · M1 · draft · Install a skill

Owners import declarative packages with instructions, ID, version, checksum, output schema, applicability, required tools and tests. Preview on synthetic data, disable and roll back. Prohibit arbitrary code.

**Acceptance.** Reject unknown schemas. New permissions await owner approval. Retain skill versions in historical reports.

<a id="api-007"></a>
### API-007 · M2 · draft · Isolate plugins

Run executable extensions separately with explicit capabilities, origin checks, time and memory limits and no direct database or application secret access.

**Acceptance.** Disabling stops new calls. Failures leave editing and built-in checks available.

<a id="api-008"></a>
### API-008 · M1 · draft · Scope MCP connections

Enumerate organisations, projects and actions per connection. For isolated organisations use a dedicated single-organisation connection or disable MCP at the owner’s discretion. Check [sharing policy](workspace.md#org-006) on grant, invocation and result delivery. Parameters cannot expand scope. Remove newly isolated organisations from mixed grants. Warn that clients with independent connections can combine previously obtained text outside Crossclause.

**Acceptance.** A single-company token reveals no other organisations, names, search results or conversations. Old shared tokens lose access on isolation. Disabling MCP also blocks dedicated tokens.

<a id="api-009"></a>
### API-009 · M1 · draft · Share agent activity between the app and MCP

Maintain document activity for built-in chat and authorised MCP calls. Both interfaces retrieve progress, results, suggestions, errors, origin and revision by operation ID. Require separate analysis permission. Include only messages and results explicitly sent to Crossclause. External chat history is outside scope.

**Acceptance.** An MCP run appears in the document without restarting it. Repeated lookup returns the same result. Revocation applies in both interfaces. Read access cannot start paid analysis. Two people and an agent edit one clause, and its [edit history](drafting.md#doc-014) shows three attributable changes with the agent’s origin and initiator.

<a id="api-010"></a>
### API-010 · M1 · draft · Populate Companies House details

On request for a UK entity, [search](https://developer-specs.company-information.service.gov.uk/companies-house-public-data-api/reference/search/search-companies) or [retrieve by number](https://developer-specs.company-information.service.gov.uk/companies-house-public-data-api/reference/company-profile/company-profile) using a server-side API key. Offer name, number, status and registered address from [registry fields](https://developer-specs.company-information.service.gov.uk/companies-house-public-data-api/resources/companyprofile) for our company or a client. Show source, time, differences and field selection. Send only the search term or number as query data.

**Acceptance.** Distinguish namesakes by number and address. Confirm before creating a profile version. Never infer VAT, bank details or signatory authority. Missing keys, quotas or failures preserve manual entry and data.

<a id="api-011"></a>
### API-011 · M1 · draft · Configure individual MCP tools

Choose tools, scope and access level on connection creation and update. Separate reads, proposals, draft edits, organisation and project creation, template management, checks and exports. Disable new tools until granted. Advertise only permitted tools and check every call server-side, including direct calls by name. Organisation creation needs a separate user right and never expands connection scope automatically.

**Acceptance.** Only one of two differently scoped connections sees editing. Revocation blocks cached schemas. Grants cannot override [isolation](#api-008), user permissions or the ban on agent approval.

<a id="api-012"></a>
### API-012 · M1 · draft · Perform work through MCP

Within [selected tools](#api-011) create organisations, projects and contracts, add and edit clauses, manage templates, read open questions, run legal checks, attacks, simulations and What If, and export DOCX and PDF. Separate [proposals](#api-004) from expressly authorised draft writes. Require expected versions for changes to existing resources and idempotency keys for writes. Preview sensitive operations for user confirmation including organisation creation, bulk edits and above-normal run budgets. Enforce hard limits.

**Acceptance.** Retries never duplicate contracts or charges. Stale writes cannot overwrite edits. Downloads require current access. Record initiator and connection in the [activity log](#api-009).
