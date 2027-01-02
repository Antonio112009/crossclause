[Home](../README.md) / [Requirements](requirements/README.md) / [Roadmap](roadmap.md)

# Verification on every development cycle

This is a repository workflow. Product requirements remain in their topic files. A clean documentation check verifies structure only. Each cycle must discover the current catalogue, execute the mapped checks again, preserve an independent run record and report regressions. Never infer completion from a task description, commit message, test name or old green report.

## Workspace performance baseline

The [17 December 2026 baseline](performance/2026-12-17-workspace.md) records the first full-duration adapter measurement.

After installing the locked dependencies, run `bash scripts/test-postgres.sh --benchmark` on an SSD-backed Docker host with at least four available CPUs and 8 GB of available memory. The two containers share CPUs 0–3 and divide the memory limit between PostgreSQL and the load generator. They use a disposable, isolated database with no application volumes. The default runs 30 seconds of warm-up and 15 minutes of measurement. For a smoke test set `CROSSCLAUSE_BENCHMARK_SECONDS=5 CROSSCLAUSE_BENCHMARK_WARMUP=1 CROSSCLAUSE_BENCHMARK_CONTRACTS=10`.

The generator runs ten independent authenticated editor scopes against the same organisation. Each editor alternates project and organisation searches for fixed synthetic terms, saving a clause in its own draft after each search. The report counts errors, prints p50 and p95 in milliseconds and reopens every draft to check its final revision and text. This baseline measures the server database adapters. HTTP processing, client rendering and the review queue require separate measurements before applying the full performance gate.

Run `bash scripts/test-compose.sh --benchmark` to measure production HTTPS requests separately. The disposable Compose stack keeps the database, web process and integrity worker on CPUs 0–3 with 8 GB of combined container memory limits. Chromium runs outside those containers. Ten synthetic editors sign in and enrol a second factor, then alternate project and organisation searches, autosave in independent drafts and enqueue checks on fixed snapshots. Timing starts at each action's HTTP request and ends with its response, excluding browser rendering and autosave debounce. The driver also validates visible search results and saved revisions and checks the stored review outcomes. Use the same duration, warm-up and contract-count settings for a shorter smoke run. Read the measured p95 values against the provisional budgets before recording gate evidence. The OPS-007 suite uses shorter workloads through both adapters and Compose to check measurement coverage, draft persistence and review completion on each verification cycle.

## Commands

Keep lost evidence blocking across repeated runs until the original level returns or the requirement is formally retired. Record the required level in the affected row. A cycle that acquires the lock leaves an unfinished marker until a new report is published. A failed build or interruption therefore preserves history but prevents resuming from the previous local result.

For the [development goal](../GOAL.md), compare local runs with their last completed cycle and hosted runs with the first parent of the tested commit. On a pull request this is the base of the merge candidate. Read the parent's catalogue and public checklist as data. Preserve their identity in the report. A missing historical ID or inconsistent baseline must fail comparison. A first local observation establishes a baseline without claiming a change. Record changed text, evidence transitions, gained and lost confirmations, blockers and the recommended next action.

Run `node scripts/verify-cycle.mjs --status [path/to/latest.json]` to inspect a completed report against the current clean Git tree. Exit 0 means the report matches and its selected checks did not block. Exit 1 identifies blocking results. Exit 2 requires fresh evidence or repair of the checkout or input. A matching tree allows the same contents after squash. Check the corresponding workflow outcome separately. Keep the downloaded artifact outside the source tree or under `.verification/`.

Run from the repository root with Node.js 26. No package installation, model or external service is required for the tracker itself. Only run suites from a trusted checkout. Test files execute local code.

```sh
node scripts/check-requirements.mjs
node scripts/verify-cycle.mjs
node scripts/verify-cycle.mjs --gate M0
node scripts/verify-cycle.mjs --gate all
node --test scripts/tests/*.test.mjs
```

The ordinary cycle permits unfinished drafts. It fails on a failing suite, a regression from a previously passing check, an unsupported verified claim or an invalid run. A gate additionally requires every active ID through the selected milestone to be confirmed. M1 includes M0. Require a passing full cycle on the final commit before claiming completion. No background timer is required.

<a id="local-checks-and-the-full-cycle"></a>
### Local checks and the full cycle

GitHub Actions runs the full cycle for every pull request. Merge only after its required `verify` job passes on the final commit. Running the same full cycle locally is optional, except in the cases listed below.

Before opening or updating a pull request, build the application and run the affected suites:

```sh
pnpm build
CROSSCLAUSE_EXPECTED_BUILD_ID="$(cat .next/BUILD_ID)" node --test --test-concurrency=1 tests/requirements/DOC-006/*.test.mjs
```

Choose the suites as follows:

1. Run the suite of every requirement whose behaviour, text or tests changed, and the suites that depend on a changed shared module. When the effect of a shared change is unclear, run the full cycle locally or wait for GitHub Actions before requesting review.
2. Run OPS-001 when a change touches a Dockerfile, a Compose file, the migrations, dependencies, or the start-up, worker and renderer scripts. Run it too when `src/server/client-pdf.ts` or one of its imports changes, because the PDF renderer image copies those files individually.
3. Run `bash scripts/test-postgres.sh --with-http` when a change touches the database, permissions or HTTP routes.
4. For documentation without a requirement change, run `node scripts/check-requirements.mjs`.

Run the full cycle locally when evidence or a requirement's status, title or stage changes, because it regenerates the public progress. Also run it when GitHub Actions is unavailable. Name the suites run locally and the run ID of the full cycle in the pull request or handover. A passing local selection never confirms the whole catalogue.

The mapped browser suites use Docker, `curl`, `unzip`, Poppler’s `pdftotext`, the pinned pnpm version and Playwright's Chromium. Install the project and browser packages before running the verification cycle. Docker must support Chromium’s sandbox for the isolated renderer.

```sh
pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
pnpm exec playwright install chromium
node scripts/verify-cycle.mjs
```

On Linux, use `pnpm exec playwright install --with-deps chromium` to install the browser's system libraries too. On Debian and Ubuntu, install `poppler-utils` for `pdftotext`. Local browser suites build the application from the checkout, start a loopback-only production server and use a disposable PostgreSQL container with synthetic accounts. Set `CROSSCLAUSE_BROWSER_BUILD_WEBPACK=1` to use Next.js's Webpack build in environments where Turbopack cannot start. A missing browser or fixture is a test failure.

GitHub Actions runs eight groups of requirements on separate hosted runners. `scripts/suite-seconds.json` holds the time each suite took on a hosted runner. The runner starts with the longest suites and gives each one to the group with the least work, allowing for the extra checks on the first runner. A suite without a recorded time counts as 20 seconds. `runsAfter` keeps OPS-007 on the same runner after OPS-001, because both build the Compose web image and the second build reuses its Docker layers. These times only decide where a suite runs. Every test file still runs once. When the groups drift apart, update the file from the `durationMs` values in the verification report. Each runner builds the exact workflow revision once and runs its browser acceptance against that Next.js build ID. The first runner also runs the migrations, PostgreSQL adapters and HTTP integration. Each browser scenario gets its own database and server. Distribute the independent files of COL-005, AST-001, AST-005 and AST-006 across the runners in turn. Each runner starts with its assigned partitions and skips empty ones. The Compose walkthrough builds and tests the deployable image separately. The required `verify` job reads the observations from the same workflow run, checks the exact revision and assigned files, and combines the partitions into one result per requirement. A missing group, missing or repeated file, failed suite or mismatched report fails the required check.

Hosted runners prepare the pinned PostgreSQL test image before starting acceptance suites. The PostgreSQL and browser fixtures resolve the same image reference. An unavailable registry can be retried during runner preparation. If preparation cannot obtain the exact image, the runner fails before executing a suite.

In a parallel local cycle, one worker runs the Compose suites in catalogue order. The installation and recovery walkthrough (OPS-001), retention checks (OPS-005) and HTTPS workload (OPS-007) each finish before the next starts. Overlapping stacks can exhaust Docker's available subnets, especially during recovery. Other workers continue with independent suites. Each suite keeps its own timeout and result, including after an earlier failure. This scheduling leaves hosted groups and Docker settings unchanged.

After two concurrent migration attempts and one replay, the PostgreSQL fixture compares the applied version ledger with the numbered migration files in that checkout. This checks [migration replay](requirements/operations.md#ops-001) before testing access boundaries or running adapter benchmarks. A missing, extra or duplicate version fails the comparison. Numbering gaps are allowed.

The cycle runs one requirement suite at a time by default. Without `CROSSCLAUSE_EXPECTED_BUILD_ID`, a local cycle first builds the production bundle once and passes its build ID to every suite, so browser fixtures reuse it instead of building again. The cycle holds its checkout lock from the start of the build through the final report. A failed or interrupted build stops the cycle before any suite runs and retains the last valid report. The build has six minutes to complete. Set `CROSSCLAUSE_VERIFY_WORKERS` to a number from 2 to 4 to run suites concurrently with the local bundle. To reuse an existing build, supply its ID in `CROSSCLAUSE_EXPECTED_BUILD_ID`. A named build must match the checkout's build ID. The required GitHub Actions run uses one worker per group. On Linux, starting a container changes the network interfaces. Chromium then cancels requests in progress with `ERR_NETWORK_CHANGED`, which can leave a page without its scripts. Add groups instead of workers to make the hosted run faster. A newer commit in a pull request cancels that pull request's unfinished run. Each worker normally runs the mapped test files one at a time. With a matching production bundle, COL-005 and OPS-005 use two slots for their independent files. AST-001 uses two slots locally and one per hosted partition. AST-005 and AST-006 run their files sequentially on each runner. COL-005 starts its longer scenarios first. The 120-second limit applies to each hosted partition or the whole local suite. Each browser scenario keeps its own database, server and synthetic account. Browser fixtures require the production process and readiness endpoint to be available before opening the browser. Fixture failures include the synthetic server log. Sign-in failures also report failed scripts and browser errors observed during startup. The cycle waits for every outcome before publishing one sorted report and releasing its checkout lock. The report records how long each suite took and lists the longest ones. A partitioned suite reports the sum of its partitions.

On Linux and macOS, the local build and each requirement suite run in their own process groups. If either exceeds its time or output limit, stop it and its child processes together. Allow a short, bounded interval for fixture shutdown before forcing any remaining processes to exit. A timed-out suite still fails. On an interrupted cycle, stop active suites and release the checkout lock without publishing a replacement report.

Set `CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS=1` to print failed assertions and scenario timings when a suite fails. Record scenario starts and completions as they occur, so a slow fixture cannot hide the result of another fixture that has already finished. The public verification job enables this setting. Use synthetic data in automated acceptance suites and keep failure messages free of credentials. The local run records retain aggregate counts and outcomes.

The self-hosting walkthrough runs with `bash scripts/test-compose.sh` after installing the browser. The fixture serves its Compose web port through a host-side HTTPS proxy on loopback. Docker assigns the web port when no smoke port is specified. The fixture keeps the same HTTPS origin and reconnects the proxy to the published web port after recreating the stack. It uses an ephemeral certificate, verifies HTTP/2 from Chromium and checks secure session cookies on the configured origin. It builds the Compose web image, starts a new installation with generated test secrets, provisions the first owner, saves a draft and shuts down the stack. A second start uses the same database volume. The browser opens the saved revision and inspects a new DOCX download before the fixture removes its own volume and image.

The OPS-001 suite uses `bash scripts/test-compose.sh --pdf` in the verification cycle and the required **Verify** workflow. This mode starts the default deployment, enables the network-isolated PDF renderer at the second start, reads searchable PDFs from the editor preview and named snapshot download and compares their saved text. The backup check confirms that the Word download, PDF download and editor preview preparation events survived restoration. It starts the recovered renderer using the backup settings and repeats both PDF operations through the separate HTTPS origin. It checks the recovered text, denies both operations to an authenticated owner of another organisation and counts the new export events.

The walkthrough also takes a database backup using the operator command and restores it to a disposable PostgreSQL container with no network. It compares revision hashes and checks that the original owner retains access and an unrelated account sees no revisions. It checks that a failed backup leaves no published archive. The walkthrough then starts a separate Compose workspace on a new HTTPS origin using the staged volume. Chromium checks the original owner's access to the exact saved revision and denies page and export access to an authenticated owner of a different organisation.

On a disposable Linux host with systemd as PID 1, run `sudo bash tests/requirements/OPS-004/systemd-rehearsal.sh`. The required **Verify** workflow runs this rehearsal on its first group runner. The script starts a fresh operator’s user manager and checks the shipped backup service, alert and persistent timer. It simulates backup command outcomes with a synthetic script, confirms the alert in the journal and tests catch-up by setting the fixture’s last-run timestamp. The Compose walkthrough separately exercises the real PostgreSQL backup and restore.

## Evidence contract

1. Read the acceptance paragraph and linked constraints. Place executable Node test files under `tests/requirements/<ID>/*.test.mjs`. Each suite owns one ID. It may invoke a shared browser, integration or manual-evidence validator. Start every test name with its ID and a space, for example `DOC-003 reconnection preserves edits`. Unlabelled tests count as incomplete. The timeout is 120 seconds per requirement. OPS-001 has six minutes to build the Compose image, restart the installation and check recovery. A passing assertion on a placeholder is never sufficient. Review coverage of success, failure, permissions and retry before sign-off. The invitation browser fixture retries the initial page navigation once when Chromium reports a changed network. Invitation creation and registration each run once. Any other navigation error fails immediately.
2. Run the cycle. Each row has a SHA-256 digest of the title, behaviour and acceptance criteria. After checking coverage, record that digest as plain text in the suite directory’s `spec.sha256`. Never refresh it automatically. Any substantive edit requires renewed review. Check dependent requirements and fixtures too.
3. For manual checks, keep a dated, attributable report outside the history folder. A suite must validate its scope, exact build, requirement digest, outcome and freshness. A prose link alone cannot satisfy an automated gate. Link the reviewed suite from the requirement using an **Evidence.** line with a relative Markdown link to the suite, for instance `../../tests/requirements/DOC-003/save.test.mjs`, then set the declared status to verified. A reviewer controls that status. The cycle never edits requirements.
4. A confirmed row requires declared verified, a matching fingerprint and a current successful suite. Passing while still draft, ready or implemented is visible separately. Retired IDs retain their history and are outside active totals. Removing a requirement without retirement is an error.

| Observed state | Interpretation |
| --- | --- |
| untested | No mapped executable suite |
| incomplete | Empty suite, skipped test or TODO |
| partial | Passing checks with requirement coverage awaiting review and no pinned digest |
| stale | The reviewed digest does not match the current requirement, or a declared verification lacks its digest |
| failed | Assertion, load, timeout or test process failure |
| passed | All executed checks passed against the reviewed text |
| retired | Historical entry only |

## Records and handover

Each valid run writes a unique JSON record under `.verification/history/`, a machine-readable `.verification/latest.json` and a human-readable `.verification/latest.md`. Compare the previous local run by ID, including changes in declared status, observed result and text. Never commit generated history or customer data. Preserve this directory between iterations on a persistent worker. On ephemeral CI, compare against the first parent and archive each new run even after a failed gate. Use separate directories per checkout. A lock prevents overlapping runs. After an interrupted process, verify it is no longer active before clearing its lock. Invalid input or an interrupted run cannot authorise release. Always inspect the current exit status and run ID.

Use the report to select the next dependency-ready item in the [roadmap](roadmap.md). A failed check takes priority over new scope. Do not retry endlessly, weaken tests, change budgets or mark items verified merely to turn a gate green. Record the blocker and stop the affected work if it cannot be resolved within scope.

## Public progress

Every cycle refreshes the generated sections of the [README](../README.md) and [product roadmap](../ROADMAP.md). Commit their changes with the behaviour and evidence. These sections contain public IDs, titles, package names, statuses and totals only. Local run history stays private. Do not edit the generated ticks directly.

The roadmap groups active requirements by package. The milestone table shows confirmed and open totals. Each requirement shows its evidence status, and verification reports break the open totals down by outcome. Independent partial updates can change their own rows without changing the milestone totals. A tick requires a confirmed row under the evidence contract above. A failing, skipped, missing or stale suite clears the tick on the next valid cycle. A package is complete only when all its active requirements are confirmed. A feature count is independent of the milestone release decision. A development workflow badge can be green while the product is unfinished.

GitHub Actions runs the tracker tests and a fresh cycle on pushes to main, pull requests and manual dispatch. It fails on a stale public snapshot, without writing to the repository. Open the run summary for the current results, including failures. On a clean runner the committed checklist is the public comparison point. A previously partial suite becoming absent, incomplete or failed is also a regression. The hosted change list flags edits under each test directory. Local runs compare test files and passing counts. Neither grants credit for editing a test. An invalid catalogue cannot refresh the checklist, so check the workflow status before relying on the last committed snapshot.

## Release history

With full main history and tags available, run `node scripts/release-history.mjs v0.1.0-alpha.1` using an actual release tag. The report reads the generated checklist in each tagged first-parent snapshot, oldest first. It records the first release with confirmed evidence for each ID alongside its state at the selected release. A later regression preserves the original introduction. A missing requirement has no confirmation. The report measures first verified availability, not first code arrival. The [release workflow](../RELEASING.md) attaches it to the release. Never infer historical coverage from the current checkout.
