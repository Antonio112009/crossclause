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

## Identity setup for the server trial

Provision three database logins in the dedicated PostgreSQL database before running `psql -X -f db/migrate.sql` as `crossclause_migrator`. The two web-process connection URLs use `crossclause_auth_app` for authentication and `crossclause_app` for application data. Keep the migration credential outside the web process.

| Setting | Server use |
| --- | --- |
| CROSSCLAUSE_ORIGIN | Exact HTTPS origin. Loopback HTTP is supported for local tests. |
| CROSSCLAUSE_AUTH_SECRET | At least 32 bytes of cryptographically generated secret material. |
| CROSSCLAUSE_AUTH_DATABASE_URL | Connection for the authentication login. |
| CROSSCLAUSE_DATABASE_URL | Connection for the application login. |
| CROSSCLAUSE_MIGRATION_DATABASE_URL | Operator-only connection for the first-owner command. |

With the migration URL in a protected operator-only environment file, enter the owner's password through standard input. The command displays the new organisation ID and refuses subsequent runs. This Bash example assumes the shell is already in the repository.

```bash
read -r -s -p "First owner password: " owner_password
printf '\n'
printf '%s' "$owner_password" | node --env-file=.env.owner scripts/provision-owner.ts owner@example.test "First Owner" "Example Organisation"
unset owner_password
```

With identity configured, the home route opens the private workspace. Sign in at `/sign-in`, enrol a time-based authenticator on the first visit and save the recovery codes offline. The workspace lists organisations where the account has an active membership. The PostgreSQL fixture exercises account creation, MFA and session revocation. A production HTTP test exercises Next.js sign-in against that fixture.

## Upgrade and recovery

Pause writes and queue processing for a consistent backup. Save the database, files, configuration and version inventory. Restore to an isolated host to verify. Review schema changes and rehearse migrations on a copy before upgrading. Afterwards test permissions, saving, search and export.

On failure stop writes. Revert images if the old version supports the schema. Otherwise restore the entire pre-migration set to separate volumes, replay deletions, verify hashes and permissions, then switch the proxy. Retain original volumes until verified. Record recovery time and potential data loss window.
