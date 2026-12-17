// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)
const archive = "synthetic PostgreSQL fixture archive\n"

async function backupFixture(t) {
  const base = await mkdtemp(join(tmpdir(), "crossclause-backup-contract-"))
  t.after(() => rm(base, { recursive: true, force: true }))
  const destination = join(base, "backup directory")
  await mkdir(destination, { mode: 0o700 })
  await writeFile(join(base, "docker"), `#!/usr/bin/env bash
set -eu
for argument in "$@"; do
  case "$argument" in
    pg_dump)
      printf '%s\\n' 'synthetic PostgreSQL fixture archive'
      if [[ "$CROSSCLAUSE_FIXTURE_BACKUP_MODE" = dump-error ]]; then
        echo 'Synthetic dump failed after writing data' >&2
        exit 1
      fi
      exit 0 ;;
    pg_restore)
      [[ $(cat) = 'synthetic PostgreSQL fixture archive' ]]
      if [[ "$CROSSCLAUSE_FIXTURE_BACKUP_MODE" = invalid-catalogue ]]; then
        echo 'Synthetic archive catalogue could not be read' >&2
        exit 1
      fi
      exit 0 ;;
  esac
done
exit 2
`, { mode: 0o700 })
  return {
    destination,
    backup: mode => run("bash", ["scripts/backup-database.sh", destination], {
      env: { ...process.env, PATH: `${base}:${process.env.PATH}`, CROSSCLAUSE_FIXTURE_BACKUP_MODE: mode },
    }),
  }
}

test("OPS-004 backup publication records version, UTC timestamp, private modes and checksums", async t => {
  const { backup, destination } = await backupFixture(t)
  const { stdout } = await backup("ok")
  const published = stdout.trim()
  const [name] = await readdir(destination)
  assert.match(name, /^crossclause-\d{8}T\d{6}Z\./)
  assert.equal(published, join(await realpath(destination), name))
  assert.equal((await stat(published)).mode & 0o777, 0o700)
  assert.equal(await readFile(join(published, "database.dump"), "utf8"), archive)
  const version = (await readFile("version.txt", "utf8")).trim()
  const timestamp = name.match(/\d{8}T\d{6}Z/)[0]
  assert.equal(await readFile(join(published, "backup-info.txt"), "utf8"),
    `format=crossclause-postgresql-1\ncreated_utc=${timestamp}\napplication_version=${version}\n`)
  const checksums = []
  for (const file of ["database.dump", "backup-info.txt"]) {
    const path = join(published, file)
    assert.equal((await stat(path)).mode & 0o777, 0o600)
    checksums.push(createHash("sha256").update(await readFile(path)).digest("hex") + "  " + file)
  }
  assert.equal(await readFile(join(published, "SHA256SUMS"), "utf8"), checksums.join("\n") + "\n")
})

test("OPS-004 partial writes and unreadable archive catalogues leave no published backup", async t => {
  const { backup, destination } = await backupFixture(t)
  for (const mode of ["dump-error", "invalid-catalogue"]) {
    await assert.rejects(backup(mode), error => error.code === 1 && error.stderr.startsWith("Synthetic"))
    assert.deepEqual(await readdir(destination), [])
  }
})
