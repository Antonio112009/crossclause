[Home](../README.md) / [Requirements](requirements/README.md)

# System architecture

## Version snapshot on 16 December 2026

Candidates reflect npm latest tags with Node on branch 26. The workstation has Node.js 26.15.0 and pnpm 12.29.0. Full compatibility and builds remain unverified.

| Component | Candidate | Purpose |
| --- | --- | --- |
| [Node.js](https://nodejs.org/en/about/previous-releases) / pnpm | 26.15.0 / 12.29.0 | Runtime and lockfile |
| [Next.js](https://nextjs.org/docs/app/getting-started/installation) | 16.5.3 | App Router, Server Components and Route Handlers |
| React / react-dom | 19.3.1 | Interactive editor and inspector |
| TypeScript | 7.0.2 | Strict mode and separate type checking |
| [Tailwind CSS](https://tailwindcss.com/docs/installation/framework-guides/nextjs) and @tailwindcss/postcss | 4.3.5 | Styling |
| [shadcn](https://ui.shadcn.com/docs/installation/next) | 4.24.1 | CLI version. Commit component sources to the project |
| [PostgreSQL](https://www.postgresql.org/support/versioning/) | 19.0 | Transactions, history, full-text search and queue |
| @modelcontextprotocol/sdk | 1.32.2 | Subject to protocol compatibility checks with clients |

Before scaffolding and each upgrade, recheck all direct dependencies including the future editor, authentication, database driver and DOCX parser. Check peerDependencies, Node support and security advisories. Verify clean installation, types, tests, production build and migrations. Pin exact versions, pnpm-lock.yaml and image digests. Record reasons and review conditions for deviations from the latest stable release.

```sh
node --version
pnpm --version
npm view node@26 version --json
for package in pnpm next react react-dom typescript tailwindcss @tailwindcss/postcss shadcn @modelcontextprotocol/sdk
do
  echo "$package"
  npm view "$package@latest" version engines peerDependencies
done
```

### Editor prototype dependency decisions

The direct packages in the first editor manifest were compared with the npm latest tags on 16 December 2026. Node 26.15.0 and pnpm 12.29.0 are the tested toolchain. The [dependency review](dependency-review.md) records the prototype's transitive licence decisions separately from version selection.

The editor does not use Next.js Image Optimisation. The optional Sharp dependency is removed from this version of Next.js through a pinned pnpm override. Revisit this decision if a feature uses server-side image processing or the deployment changes to Next.js standalone output. See the [framework's Sharp requirements](https://nextjs.org/docs/messages/sharp-missing-in-production).

Letterhead logos use the MIT-licensed [pngjs 7.0.0](https://registry.npmjs.org/pngjs/latest) for bounded server-side decoding and normalisation of static PNG files. The package has no runtime dependencies. The Node 26 application uses [the 6.0.5 declarations](https://www.npmjs.com/package/@types/pngjs/v/6.0.5) and leaves image resizing to the client presentation. The Next.js image optimisation override still applies.

## Process boundaries

Use one TypeScript repository initially. Next.js serves the browser, HTTP API and [MCP](https://modelcontextprotocol.io/specification/latest/basic/transports). All three invoke the same domain commands with user context. Consider a separate Hono API if independent scaling needs are measured or transport compatibility requires it. At present it would duplicate routing and access control.

A separate worker from the same code handles lengthy analysis, import and export. Persist snapshot and job transactionally. Lease jobs for a limited time, recheck permissions and key results uniquely by run and stage. Retry only unfinished steps with bounded attempts. Record model, instruction version, documents, sources and errors per branch. Reproducible inputs do not guarantee identical model text.

## Live editing

Use an authenticated document channel for [collaboration](requirements/collaboration.md#col-003). Separate disposable cursor and presence updates from durable, attributed changes. Recheck access on connection, subscription, reconnection and each operation. Invalidate active subscriptions on revocation. Acknowledge durable changes only after persistence. Deduplicate retries by operation ID and rebuild the working state from a checkpoint and subsequent changes.

Use one revision boundary for co-editing, exports, reviews, AI edits and MCP. A selective reversal appends an inverse change against the latest state. Preserve original attribution when compacting history. Derive in-app notifications from committed events with recipient-specific access checks. Before choosing an editor and synchronisation library, test concurrent price replacements, moving a commented clause during an edit, offline replay and selective undo using [scenario Q](acceptance.md#q).

## Storage model

| Relationships | Invariant |
| --- | --- |
| User → Membership → Organization → Project → ProjectGrant | Grants never spill into adjacent projects |
| Organization → ExchangePolicy, User → PersonalLibrary | Merge permitted per-organisation query results and recheck grants before delivery |
| Organization → CompanyProfileVersion, Project ↔ Party | Subsidiaries retain separate boundaries. Clients do not own projects |
| Organization → Party → ProfileVersion | Bind versioned profiles to transaction roles |
| Conversation → AgentAction → Revision, Preference → Source | Record access scope, versions and initiator. Rebuild model context after revocation |
| Project → Document → Revision → ClauseVersion | ClauseId persists across revisions. Clause versions belong to snapshots |
| Revision → AttachmentRevision, ClauseVersion → Edge → ClauseVersion | Edges record type, span, author and status |
| Source → SourceVersion → RuleVersion → RulePackVersion | Reports pin exact versions |
| ReviewRun → CheckRun → Finding → Decision | Append decisions with author and time |
| ScenarioVersion → Run → Dependency, Simulation → Round | Fix revisions, assumptions and dependencies before execution |
| NegotiationRound → SentRevision → IncomingChange | Match incoming changes against the exact sent snapshot |
| Amendment → EffectiveChange → ClauseVersion | Build dated consolidated text with provenance |
| ModelBinding → Execution → UsageEvent | Record tariff and actual identifier per call. Reserve and account idempotently |
| Connection → Grant, Job → Artifact, AuditEvent | Technical records respect access scope too |

Use [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and composite foreign keys including organisation on restricted tables. Web and worker roles neither own tables nor bypass RLS. Set context per transaction. Test pooled connection reuse across organisations. Store clauses as a versioned structured tree with a search projection. Keep files on private volumes under opaque keys with hashes. Start with PostgreSQL FTS and assess vector indexing after [quality comparison](requirements/connections.md#lnk-006).

## Parallel implementation order

Agree access context, snapshot schema and a synthetic [acceptance example](acceptance.md) first. Then separate editor work against fixtures, storage policies and deterministic checks. Assign one owner per task for shared schema changes. Integrate the worker, exporter and client adapters afterwards.

## Deployment and service contracts

```mermaid
flowchart LR
  Browser --> Proxy
  MCPClient --> Proxy
  Proxy --> Web[Next.js web, API and MCP]
  Proxy --> Sync[Authenticated document channel]
  Web --> Domain[Shared TypeScript domain commands]
  Sync --> Domain
  Worker --> Domain
  Domain --> PG[(PostgreSQL)]
  PG --> Worker[Leased jobs and outbox]
  Worker --> Files[(Private artefacts)]
  Worker --> Render[Isolated parser and print renderer]
  Worker --> Policy[Approved outbound adapters]
  Policy --> Sources[Sources and models]
```

Deploy the document channel behind the same origin. It can run as a separate long-lived process from the same repository where upgrades or socket lifetimes cannot be served by the web runtime. Share authorisation and revision logic. Update the [hosting procedure](guides/hosting.md) for the chosen topology before packaging. The worker polls durable jobs. Transient signals may wake a worker but cannot replace durable records. Keep parsers and renderers outside the network-enabled provider context.

| Boundary | Required inputs | Result and recovery |
| --- | --- | --- |
| Read | Authenticated actor, selected scope, resource, action | Recheck policy before delivery. Missing and inaccessible objects share the same outward result |
| Edit | Server-derived actor and grant, document, base sequence, operation ID, typed payload | Committed sequence or a structured conflict. Reused key with a different payload is rejected |
| Freeze | Document head, selected schedules, template and style versions | Revision ID and manifest hash. A stale base requires refresh |
| Review | Pinned manifest, rule pack, scenario, permitted context and model binding | Job ID, per-step status, cited findings and usage events. No automatic replay of ambiguous charges |
| Export | Authorised revision, format, presentation version | Private artefact with hash. Recheck access before download and discard partial output |
| Incoming integration | Connection, named tool, validated parameters, requested scope | Intersect grants and invoke the same command. An MCP session cannot create broader rights |

### Review execution

1. Snapshot before queueing. Record the selected legal territory, effective date and unresolved facts. Perform local checks first.
2. Build an authorised context separately for each reviewing side. Link excerpts to versioned source ranges. A source outage becomes a coverage gap.
3. Apply outbound policy and reserve spend before any model call. Persist stage results separately. Fan out independent tasks with per-provider concurrency limits and cancellation.
4. Validate references and structured results. Keep rejected citations visible as incomplete evidence. Present conflicting conclusions separately. An edit proposal is a distinct command.
5. On a committed edit, derive affected scenarios from the dependency index. Coalesce pending work and preserve old results against their original manifest. Never label an older run current.

### Failure and deployment checks

Use a correlation ID across web, sync and worker. Monitor queue age, failed stages, denied operations, reconnect rate, p95 saves, export duration and reserved versus settled cost. Avoid logging document text, keys or prompts. Liveness checks process health. Readiness checks schema compatibility, database connectivity and required storage. A failed optional model disables only affected operations. Drain jobs and sockets before upgrades. Validate [restore procedures](guides/hosting.md) and the [database invariants](database.md) on synthetic data.

See the [editor decision](editor.md), [design system](design-system.md), [roadmap](roadmap.md) and [verification contract](verification.md).
