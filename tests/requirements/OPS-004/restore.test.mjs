// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)
const volume = "a".repeat(64)
const container = "b".repeat(64)
const image = "postgres:19.0@sha256:" + "c".repeat(64)
const contents = "synthetic archive\n"
const metadata = "format=crossclause-postgresql-1\ncreated_utc=20261218T220000Z\napplication_version=0.1.0-alpha.1\n"

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "crossclause-stage-recovery-"))
  t.after(() => rm(root, { force: true, recursive: true }))
  const backup = join(root, "completed backup")
  const log = join(root, "docker-actions")
  await mkdir(backup, { mode: 0o700 })
  await writeFile(log, "")
  await writeFile(join(backup, "database.dump"), contents)
  await writeFile(join(backup, "backup-info.txt"), metadata)
  await writeFile(join(backup, "SHA256SUMS"), [["database.dump", contents], ["backup-info.txt", metadata]]
    .map(([file, body]) => createHash("sha256").update(body).digest("hex") + "  " + file + "\n").join(""))
  await writeFile(join(root, "docker"), `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> "$CROSSCLAUSE_RESTORE_TEST_LOG"
case "$1 $2" in
  'compose --env-file') printf '%s\\n' '${image}' ;;
  'volume create') printf '%s\\n' '${volume}' ;;
  'volume rm') [[ "$3" = '${volume}' ]] ;;
  'create --network') printf '%s\\n' '${container}' ;;
  'exec --interactive')
    if [[ "$*" == *" pg_restore "* ]]; then
      [[ $(cat) = 'synthetic archive' ]]
      if [[ "$CROSSCLAUSE_RESTORE_TEST_MODE" == 'restore-error' ]]; then
        echo 'Synthetic private contract content in database error' >&2
        exit 1
      fi
      if [[ "$CROSSCLAUSE_RESTORE_TEST_MODE" == 'missing-companions' ]]; then
        rm -- "$CROSSCLAUSE_RESTORE_TEST_ARCHIVE/installation.env" "$CROSSCLAUSE_RESTORE_TEST_ARCHIVE/installation-info.txt" "$CROSSCLAUSE_RESTORE_TEST_ARCHIVE/INSTALLATION-SHA256SUMS"
      fi
    elif [[ "$*" == *" psql "* && "$*" == *" --single-transaction "* ]]; then
      program=$(cat)
      [[ "$program" == *'AS journal_incomplete'* && "$program" == *"removed_projects"* ]]
      if [[ "$CROSSCLAUSE_RESTORE_TEST_MODE" == 'invalid-replay-result' ]]; then
        printf '0\\t0\\n'
      else
        printf '0\\t0\\t0\\n'
      fi
    else
      cat >/dev/null
    fi ;;
  'inspect --format')
    if [[ "$CROSSCLAUSE_RESTORE_TEST_MODE" == 'unclean-stop' ]]; then
      echo 137
    else
      echo 0
    fi ;;
  *)
    case "$1" in
      start|stop|rm) : ;;
      exec)
        if [[ "$*" == *"crossclause.schema_migration"* ]]; then echo 72; fi ;;
      *) exit 2 ;;
    esac ;;
esac
`, { mode: 0o700 })

  return {
    backup,
    actions: () => readFile(log, "utf8"),
    restore: (mode = "ok", secrets = {}, choice = ["--no-deletion-journal"]) => run("bash", ["scripts/restore-database.sh", backup, ...choice], {
      env: {
        ...process.env,
        PATH: root + delimiter + process.env.PATH,
        CROSSCLAUSE_DB_ADMIN_PASSWORD: "1".repeat(64),
        CROSSCLAUSE_MIGRATOR_PASSWORD: "2".repeat(64),
        CROSSCLAUSE_AUTH_PASSWORD: "3".repeat(64),
        CROSSCLAUSE_APP_PASSWORD: "4".repeat(64),
        CROSSCLAUSE_RESTORE_TEST_LOG: log,
        CROSSCLAUSE_RESTORE_TEST_ARCHIVE: backup,
        CROSSCLAUSE_RESTORE_TEST_MODE: mode,
        ...secrets,
      },
    }),
  }
}

test("OPS-004 stages an isolated volume and publishes its name after a clean database stop", async t => {
  const { restore, actions } = await fixture(t)
  const { stdout, stderr } = await restore()
  assert.equal(stdout.trim(), volume)
  assert.match(stderr, /^Staged Crossclause 0\.1\.0-alpha\.1 from 20261218T220000Z in \d+s\.$/m)
  assert.match(stderr, /^The operator declared that the source installation has no deletion journal\.$/m)
  const calls = (await actions()).trim().split("\n")
  assert.equal(calls[1], "volume create --driver local --label com.crossclause.purpose=recovery")
  assert(calls[2].startsWith("create --network none "))
  assert(calls[2].endsWith(`--mount type=volume,source=${volume},target=/var/lib/postgresql ${image}`))
  assert(calls.some(line => line.includes("pg_restore --no-password --single-transaction --exit-on-error")))
  assert.deepEqual(calls.slice(-3), [
    "stop --time 60 " + container,
    "inspect --format {{.State.ExitCode}} " + container,
    "rm " + container,
  ])
  assert(!calls.some(line => line.includes("1".repeat(64))))
})

test("OPS-004 rejects missing recovery decisions, secrets and a tampered archive before allocating anything", async t => {
  const { backup, restore, actions } = await fixture(t)
  for (const choice of [[], ["--replay-deletions"], ["--no-deletion-journal", "--replay-deletions", "journal.tsv"]]) {
    await assert.rejects(restore("ok", {}, choice), error => error.code === 2 && error.stdout === "" && /Usage:/.test(error.stderr))
  }
  await assert.rejects(restore("ok", { CROSSCLAUSE_APP_PASSWORD: "" }), /Set CROSSCLAUSE_APP_PASSWORD/)
  await writeFile(join(backup, "database.dump"), "changed archive\n")
  await assert.rejects(restore(), /The backup checksums do not match/)
  assert.equal(await actions(), "")
})

test("OPS-004 restores an installation archive with complete settings and rejects incomplete or changed companions", async t => {
  const { backup, restore, actions } = await fixture(t)
  const settings = "CROSSCLAUSE_ORIGIN=https://example.test\n"
  const info = "format=crossclause-compose-settings-1\ncompose_project=example\n"
  const companions = [["installation.env", settings], ["installation-info.txt", info]]
  await writeFile(join(backup, companions[0][0]), settings)
  await assert.rejects(restore(), /installation settings are incomplete or their checksums do not match/)
  assert.equal(await actions(), "")
  await writeFile(join(backup, companions[1][0]), info)
  await writeFile(join(backup, "INSTALLATION-SHA256SUMS"), companions
    .map(([name, body]) => createHash("sha256").update(body).digest("hex") + "  " + name + "\n").join(""))
  await writeFile(join(backup, companions[0][0]), "CROSSCLAUSE_ORIGIN=https://changed.test\n")
  await assert.rejects(restore(), /installation settings are incomplete or their checksums do not match/)
  assert.equal(await actions(), "")
  await writeFile(join(backup, companions[0][0]), settings)
  assert.equal((await restore()).stdout.trim(), volume)
  await assert.rejects(restore("missing-companions"), error =>
    error.stdout === "" && error.stderr.includes("The backup changed during recovery."))
  assert((await actions()).trim().endsWith("volume rm " + volume))
})

for (const [mode, error] of [
  ["restore-error", /^Could not restore the PostgreSQL archive\.$/m],
  ["invalid-replay-result", /^The recovery database did not report the replay result\.$/m],
  ["unclean-stop", /^The recovery database did not shut down cleanly\.$/m],
]) {
  test("OPS-004 discards the new volume after " + mode, async t => {
    const { restore, actions } = await fixture(t)
    await assert.rejects(restore(mode), failure =>
      failure.code === 1 && failure.stdout === "" && error.test(failure.stderr) &&
      !failure.stderr.includes("Synthetic private contract content"))
    assert.deepEqual((await actions()).trim().split("\n").slice(-2), [
      "rm --force " + container,
      "volume rm " + volume,
    ])
  })
}
