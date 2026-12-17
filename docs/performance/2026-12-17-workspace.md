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

Both runs measure database adapters. HTTP processing, client rendering and concurrent review remain open under OPS-007.
