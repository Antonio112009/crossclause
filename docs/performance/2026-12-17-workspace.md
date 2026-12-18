[Home](../../README.md) / [Verification](../verification.md) / [Performance requirements](../requirements/operations.md#ops-007)

# Workspace performance on 17 December 2026

This baseline used the application adapters from commit 112c413e6256067b34850dec77ac255cc374f97c on PostgreSQL 19.0 and Node.js 26.15.0. The isolated containers shared four CPUs and 8 GB of memory on the development host. The fixture held 100,000 fictional clauses in 1,000 agreements across ten projects. Ten authorised editor scopes saved to different drafts and alternated project and organisation searches.

The run warmed up for 30 seconds and measured 900.8 seconds. Each operation completed 7,083 samples without an error. All ten drafts reopened at the expected revision with the last acknowledged wording.

| Operation | p50 | p95 | Target p95 | Result |
| --- | ---: | ---: | ---: | --- |
| Search | 841.9 ms | 2,696.8 ms | 1,000 ms | Above target |
| Save | 15 ms | 26 ms | 500 ms | Within target |

## Repeat with the current-clause index

The indexed application adapters at commit dcc18f3147d1891baf6908212ad488ae5869f786 used the same fixture, resource limits and 30-second warm-up. Across 900.3 measured seconds each operation completed 21,125 samples without an error. All ten drafts reopened at the expected revision with their last acknowledged wording.

| Operation | p50 | p95 | Target p95 | Result |
| --- | ---: | ---: | ---: | --- |
| Search | 248 ms | 974.9 ms | 1,000 ms | Within target |
| Save | 22 ms | 38.4 ms | 500 ms | Within target |

## Repeat with concurrent saved checks

The application adapters at commit `b77ee36e836aff133a64b15a6fcce2ac6ac22a66` used the same PostgreSQL, Node.js, fixture and resource limits. The ten editors also submitted structural checks on their fixed snapshots during the same search and save cycles. A concurrent worker claimed runs from PostgreSQL and read the revision recorded by each request.

The run warmed up for 30 seconds and measured 900.5 seconds. The worker completed all 2,122 queued checks across warm-up and measurement. Each result retained its fixed revision and coverage of 100 clauses. The ten working drafts reopened at the expected revisions with the last acknowledged wording.

| Operation | Measured samples | Errors | p50 | p95 | Target p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search | 20,489 | 0 | 269.4 ms | 954.1 ms | 1,000 ms |
| Save | 20,489 | 0 | 23.7 ms | 39.1 ms | 500 ms |
| Submit check | 2,054 | 0 | 21 ms | 35.6 ms | 2,000 ms |

Run the same workload with the disposable database fixture.

```sh
CROSSCLAUSE_BENCHMARK_REVIEW=1 bash scripts/test-postgres.sh --benchmark
```

## Repeat after current-revision search filters

This adapter run merged archive search candidate `37f925a18988ec4cb6bdc1c1ad359e3ce979737f` onto main `cf8b63f0f21e0cbb67095f300ffbf5180877140a` (tree `e4d53055c0f566a11cfe3b5f346c2af2000a6436`). It used the same PostgreSQL and Node.js versions and resource limits. The workload used default project and organisation search scopes. Archive opt-in and individual filters were outside the timed queries.

The 30-second warm-up preceded 900.2 seconds of measurement. PostgreSQL and the worker completed all 2,683 checks across both phases. Every check retained its fixed revision and coverage of 100 clauses. The ten drafts reopened with the last acknowledged wording and expected revision.

| Operation | Measured samples | Errors | p50 | p95 | Target p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search | 25,879 | 0 | 222.7 ms | 725 ms | 1,000 ms |
| Save | 25,879 | 0 | 20.1 ms | 30.1 ms | 500 ms |
| Submit check | 2,592 | 0 | 19 ms | 28 ms | 2,000 ms |

These four runs cover the server adapters and PostgreSQL.

## Production HTTPS smoke run

The browser workload used the Compose stack with a loopback HTTPS proxy. Ten synthetic editors signed in and completed second-factor enrolment before the timed work. The sample held 1,000 clauses and ran for 12.7 seconds after a three-second warm-up. All 30 checks completed on their fixed snapshots and all ten drafts reopened at the expected revisions. The timing starts with the browser's HTTP request and ends with its response, excluding client rendering and autosave debounce. This is a short check of the HTTPS measurement path.

| Operation | Measured samples | Errors | p50 | p95 |
| --- | ---: | ---: | ---: | ---: |
| Search | 155 | 0 | 28.5 ms | 57.5 ms |
| Save | 155 | 0 | 28.3 ms | 53.7 ms |
| Submit check | 20 | 0 | 67.9 ms | 114.2 ms |

## Production HTTPS at full scale

On 17 December 2026 UTC, commit `158bb83a5a1065a4e90acf69e998c3242272cd00` (tree `67d931f3039703bd8de7467b563b11509ffda9eb`) ran the production Docker Compose installation with PostgreSQL 19.0 and Node.js 26.15.0. The database, application and worker shared four CPUs and 8 GB of memory. A loopback TLS proxy and Chromium ran outside those limits.

Ten signed-in editors ran the default workspace and project searches against 100,000 fictional clauses, saved in distinct drafts and submitted structural checks on pinned revisions. A 30-second warm-up preceded 900.9 measured seconds. Chromium reported the time between the request start and response end. Rendering and the autosave delay were outside the timed interval.

| Operation | Measured samples | Errors | p50 | p95 | Target p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search | 10,490 | 0 | 103.1 ms | 251 ms | 1,000 ms |
| Save | 10,490 | 0 | 12.4 ms | 25.6 ms | 500 ms |
| Submit check | 1,054 | 0 | 21.7 ms | 45.1 ms | 2,000 ms |

All ten drafts reopened at the expected revisions with the last acknowledged wording. All 1,094 checks requested across both phases completed on their pinned 100-clause revisions. No runs remained pending and the warm-up reported zero errors.

Run the full HTTPS workload with the disposable Compose fixture.

```sh
bash scripts/test-compose.sh --benchmark
```

## Production HTTPS repeat on 18 December 2026

The repeat used main commit `f1ba3d995674c9ab8f44e58f9e253de033019b5d` (tree `23c651462c135c581a132799aae24858d09d6d58`). This build includes revised search, date filters and the saved-revision search route. The workload still alternated default project and organisation searches. It did not time individual filters or saved-revision search.

The follow-up used the same PostgreSQL and Node.js versions, Compose limits, 100,000 fictional clauses and ten signed-in editors. It warmed up for 30 seconds and measured 900.8 seconds. The timings cover Chromium request start to response end. Rendering and the autosave delay remain outside the measured interval.

| Operation | Measured samples | Errors | p50 | p95 | Target p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search | 10,451 | 0 | 106.9 ms | 257.7 ms | 1,000 ms |
| Save | 10,451 | 0 | 13 ms | 25.4 ms | 500 ms |
| Submit check | 1,051 | 0 | 22.5 ms | 44.6 ms | 2,000 ms |

All ten drafts reopened at the expected revisions with the last acknowledged wording. All 1,091 structural checks requested across both phases completed on their pinned 100-clause revisions. No runs remained pending and the warm-up reported zero errors.

## Production HTTPS repeat after linked-schedule coverage on 18 December 2026

The repeat used main commit `2cd2438459e8e81c0ab1f1f58f550a83f1c1045d` (tree `5938771fcf1938e2a931d02d52458f687481a90e`) and web image `sha256:f3b9b8da038c72dbbf275ad89b0db2443d6388f87bd49e34d81ae52fa54ff451`. The arm64 Compose services used PostgreSQL 19.0 and Node.js 26.15.0 in the Docker Desktop Linux VM. The database, web process and integrity worker shared four CPUs and 8 GB of container memory. Chromium from Playwright 1.66.0 and the loopback HTTPS proxy ran on the macOS host outside those limits.

Ten signed-in synthetic editors used the project and organisation search scopes, saved in distinct drafts and submitted structural checks on fixed snapshots among 100,000 fictional clauses. A 30-second warm-up preceded 900.7 measured seconds. Chromium measured from request start to response end.

| Operation | Measured samples | Errors | p50 | p95 | Target p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search | 10,306 | 0 | 107.7 ms | 282.3 ms | 1,000 ms |
| Save | 10,306 | 0 | 14 ms | 27 ms | 500 ms |
| Submit check | 1,035 | 0 | 27.1 ms | 51.9 ms | 2,000 ms |

All ten drafts reopened at the expected revisions with the last acknowledged wording. All 1,075 structural checks requested across both phases completed on their pinned revisions. No runs remained pending and the warm-up reported zero errors. The [measurement record](../../tests/requirements/OPS-007/https-full.json) identifies the measured build and fixture. The current-build smoke tests continue to check scope, persistence and review completion.
