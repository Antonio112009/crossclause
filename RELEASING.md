[Home](README.md) · [Version policy](VERSIONING.md) · [Verification](docs/verification.md)

# Release guide

## Prepare a proposal

Release Please runs on main after the root application manifest, pnpm lockfile and Dockerfile exist. Until then a run reports the design stage and stops before creating a PR, tag or image. Keep the initial release manifest empty until the first release PR. The simple strategy updates `version.txt`, `.release-please-manifest.json` and [CHANGELOG.md](CHANGELOG.md). The first version comes from `initial-version`.

1. Merge small conventional PRs. Review the generated release PR, including the version, release notes, breaking changes and verification results. A maintainer may need to approve the [bot-triggered check runs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). The bot never approves its own PR.
2. For a deliberate channel transition such as 0.1.0-alpha.2, 0.1.0, beta or rc, set the exact `release-as` in the root package of `release-please-config.json` through a reviewed PR. Remove this override immediately after publication before merging more product changes. Check the proposed version against the [version policy](VERSIONING.md).
3. Review the first prototype walkthrough or the applicable milestone gate. For the first preview, run `bash scripts/test-compose.sh` from the exact candidate checkout with the [browser prerequisites](docs/verification.md). Inspect third-party notices, migrations, backup and rollback evidence. Rehearse the upgrade with synthetic data. Reject a release with a failed gate, unreviewed compatibility break or inaccessible source.
4. **Squash-merging the release PR authorises publication.** Keep its generated title and labels. Do not enable automatic merging. Release Please publishes the GitHub release and protected tag. The same workflow builds from that exact tag, attaches a requirement history and publishes a GHCR image with an SPDX SBOM attestation. Inspect the digest and attached report before recommending an upgrade.

## Distribution and recovery

Use `ghcr.io/antonio112009/crossclause`. Each release receives its exact version and a full `sha-<commit>` tag. Preview channels use `alpha`, `beta` or `rc`. Unsuffixed 0.x builds use `preview`. Stable builds also advance the minor, major and `latest` aliases. The optional `edge` build tracks a manually selected current main build for testing. Production deployments should pin an exact digest. Fetch the [image SBOM](https://docs.docker.com/build/metadata/attestations/sbom/) with `docker buildx imagetools inspect IMAGE@DIGEST --format '{{ json .SBOM.SPDX }}'`.

Before upgrading, record the old image digest, schema revision and configuration. Back up the database, files and required key material and verify an isolated restore. Prefer additive migrations, backfill, switch readers, then remove old fields in a later compatible window. Test interrupted migrations and retries. For rollback, stop writes first. Reuse the old image only with a compatible schema. Otherwise restore matching data and configuration together, reconcile later writes and verify access boundaries before reopening.

If publication fails, inspect the tag and registry before retrying. Re-run only the failed job for the same commit when no image was published. Never overwrite an existing version or advance a channel backwards. For a defective published build warn users, document recovery and issue a new patch from main. Do not delete the original tag.
