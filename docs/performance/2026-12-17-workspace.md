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

All three runs measure the server adapters and PostgreSQL. HTTP and browser rendering remain open under OPS-007.
