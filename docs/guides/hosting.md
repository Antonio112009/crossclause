[Home](../../README.md) / [Operational requirements](../requirements/operations.md)

# Single-server hosting

Draft M0 guide. Images, compose.yaml, .env.example and administrative commands are pending. Replace this draft with a verified installation procedure after a clean-server trial before release.

## Preparation

1. Prepare Linux with Docker Engine and Compose, persistent encrypted storage and an independent backup destination. Use the [pilot workload](../requirements/operations.md#ops-007) for sizing. Estimate local inference resources separately.
2. Configure DNS and TLS at the reverse proxy. Expose HTTPS to users and restrict administration. Keep the database, worker and storage internal. For private installations use internal DNS and a VPN.
3. Obtain a signed release and verify checksums and image versions. Use the release example to set the application URL, database connection, storage paths and references to session and encryption secrets. Keep secrets outside Git. Verify keys remain available after server loss.

## First launch

Proposed sequence from a future release directory after configuring secrets. The migration service must wait for database readiness and complete successfully before application startup.

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait db
docker compose run --rm migrate
docker compose up -d --wait web worker
docker compose ps
```

Use the release’s one-time local command to create the first owner. Verify sign-in, MFA, disabled public registration, proxy access and worker readiness. Create a test project, run [scenario A](../acceptance.md#a), restart and compare the snapshot. Configure alerts for job failures, backup problems and disk usage.

## Upgrade and recovery

Pause writes and queue processing for a consistent backup. Save the database, files, configuration and version inventory. Restore to an isolated host to verify. Review schema changes and rehearse migrations on a copy before upgrading. Afterwards test permissions, saving, search and export.

On failure stop writes. Revert images if the old version supports the schema. Otherwise restore the entire pre-migration set to separate volumes, replay deletions, verify hashes and permissions, then switch the proxy. Retain original volumes until verified. Record recovery time and potential data loss window.
