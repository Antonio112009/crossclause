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
const web = "a".repeat(64)
const db = "b".repeat(64)
const pdf = "c".repeat(64)
const secret = "synthetic private operator setting"

async function installationFixture(t) {
  const base = await mkdtemp(join(tmpdir(), "crossclause-installation-backup-"))
  t.after(() => rm(base, { force: true, recursive: true }))
  const destination = join(base, "backup directory")
  const marker = join(base, "dumped")
  await mkdir(destination, { mode: 0o700 })
  await writeFile(join(base, "docker"), `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'compose --project-directory')
    joined="$*"
    [[ "$joined" == *' --project-name chosen-project '* && "$joined" == *' --env-file chosen.env '* ]]
    case "$joined" in
      *' ps --all --quiet web')
        echo '${web}'
        if [[ "$INSTALLATION_FIXTURE_MODE" == ambiguous ]]; then echo '${db}'; fi ;;
      *' ps --quiet db') echo '${db}' ;;
      *' pg_dump '*)
        touch "$INSTALLATION_FIXTURE_MARKER"
        printf '%s\\n' 'synthetic database archive'
        if [[ "$INSTALLATION_FIXTURE_MODE" == dump-failed ]]; then echo '${secret}' >&2; exit 1; fi ;;
      *' pg_restore '*) [[ $(cat) == 'synthetic database archive' ]] ;;
      *) exit 20 ;;
    esac ;;
  'container inspect')
    case "\${@: -1}" in
      '${web}')
        [[ "$*" == *'range .Config.Env'* && "$*" == *'CROSSCLAUSE_ORIGIN'* && "$*" == *'CROSSCLAUSE_ONLINE_RESEARCH'* && "$*" == *'CROSSCLAUSE_LEGAL_RESEARCH'* && "$*" == *'CROSSCLAUSE_DISPUTE_SIMULATION'* && "$*" == *'CROSSCLAUSE_EXPERIENCE_GENERATOR'* && "$*" == *'CROSSCLAUSE_SEMANTIC_REVIEW'* && "$*" == *'CROSSCLAUSE_NEGOTIATION'* && "$*" == *'CROSSCLAUSE_DEAL_CONSISTENCY'* ]]
        [[ "$*" != *'{{json .Config}}'* && "$*" != *'{{json .Config.Env}}'* ]]
        [[ "$*" == *'.State.Running'* && "$*" == *'.NetworkSettings.Ports'* && "$*" == *'.HostConfig.PortBindings'* ]]
        port=32081
        if [[ "$INSTALLATION_FIXTURE_MODE" == changed && -e "$INSTALLATION_FIXTURE_MARKER" ]]; then port=32082; fi
        printf 'image="crossclause:local"\\nimage_id="sha256:${web}"\\nproject="chosen-project"\\n'
        if [[ "$INSTALLATION_FIXTURE_MODE" == unsafe ]]; then
          printf 'origin="https://contracts.example.org\\\\nCROSSCLAUSE_AUTH_SECRET=synthetic"\\n'
        else
          printf 'origin="https://contracts.example.org"\\n'
        fi
        if [[ "$INSTALLATION_FIXTURE_MODE" == base ]]; then
          # A container deployed before the online research setting was introduced.
          printf 'chat="0"\\npdf="false"\\ncompanies="false"\\n'
        else
          printf 'chat="1"\\npdf="true"\\ncompanies="true"\\n'
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-generator ]]; then
            printf 'generator="on"\\n'
          else
            printf 'generator="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-semantic ]]; then
            printf 'semantic="on"\\n'
          else
            printf 'semantic="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-negotiation ]]; then
            printf 'negotiation="on"\\n'
          else
            printf 'negotiation="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-deal ]]; then
            printf 'deal="on"\\n'
          else
            printf 'deal="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-simulation ]]; then
            printf 'simulation="yes"\\n'
          else
            printf 'simulation="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-legal ]]; then
            printf 'legal="true"\\n'
          else
            printf 'legal="1"\\n'
          fi
          if [[ "$INSTALLATION_FIXTURE_MODE" == invalid-research ]]; then
            printf 'research="true"\\n'
          else
            printf 'research="1"\\n'
          fi
        fi
        printf 'bind="127.0.0.1"\\nport="%s"\\n' "$port" ;;
      '${db}') printf 'image="postgres:19"\\nimage_id="sha256:${db}"\\n' ;;
      '${pdf}') printf 'image="crossclause-pdf:local"\\nimage_id="sha256:${pdf}"\\n' ;;
      *) exit 21 ;;
    esac ;;
  'container ls')
    [[ "$*" == *'label=com.docker.compose.project=chosen-project'* ]]
    [[ "$*" == *'label=com.docker.compose.service=pdf-renderer'* ]]
    echo '${pdf}' ;;
  *) exit 22 ;;
esac
`, { mode: 0o700 })
  return {
    destination,
    backup: mode => run("bash", ["scripts/backup-installation.sh", destination, "--env-file", "chosen.env", "--project-name", "chosen-project"], {
      env: { ...process.env, PATH: `${base}:${process.env.PATH}`, INSTALLATION_FIXTURE_MODE: mode, INSTALLATION_FIXTURE_MARKER: marker,
        CROSSCLAUSE_AUTH_SECRET: secret, CROSSCLAUSE_COMPANIES_HOUSE_API_KEY: secret },
    }),
  }
}

test("OPS-004 installation backup publishes private checksummed Compose settings without credentials", async t => {
  const { backup, destination } = await installationFixture(t)
  const { stdout, stderr } = await backup("optional-services")
  const archive = stdout.trim()
  assert.equal(archive, join(await realpath(destination), (await readdir(destination))[0]))
  assert.equal((await readdir(destination)).length, 1)
  assert.equal((await stat(archive)).mode & 0o777, 0o700)
  assert.equal(await readFile(join(archive, "database.dump"), "utf8"), "synthetic database archive\n")
  assert.equal(await readFile(join(archive, "installation.env"), "utf8"), [
    "CROSSCLAUSE_IMAGE=crossclause:local", "CROSSCLAUSE_ORIGIN=https://contracts.example.org", "CROSSCLAUSE_WEB_PORT=32081",
    "CROSSCLAUSE_LOCAL_CHAT=1", "CROSSCLAUSE_ONLINE_RESEARCH=1", "CROSSCLAUSE_LEGAL_RESEARCH=1",
    "CROSSCLAUSE_DISPUTE_SIMULATION=1", "CROSSCLAUSE_EXPERIENCE_GENERATOR=1", "CROSSCLAUSE_SEMANTIC_REVIEW=1", "CROSSCLAUSE_NEGOTIATION=1", "CROSSCLAUSE_DEAL_CONSISTENCY=1", "CROSSCLAUSE_PDF_IMAGE=crossclause-pdf:local", "",
  ].join("\n"))
  const info = await readFile(join(archive, "installation-info.txt"), "utf8")
  assert.equal(info, ["format=crossclause-compose-settings-1", "compose_project=chosen-project", `web_image_id=sha256:${web}`,
    "database_image=postgres:19", `database_image_id=sha256:${db}`, "pdf=true", "companies_house=true", `pdf_image_id=sha256:${pdf}`, ""].join("\n"))
  for (const [checksum, names] of [["SHA256SUMS", ["database.dump", "backup-info.txt"]],
    ["INSTALLATION-SHA256SUMS", ["installation.env", "installation-info.txt"]]]) {
    const expected = []
    for (const name of names) {
      const file = join(archive, name)
      assert.equal((await stat(file)).mode & 0o777, 0o600)
      const bytes = await readFile(file)
      assert(!bytes.includes(secret))
      expected.push(`${createHash("sha256").update(bytes).digest("hex")}  ${name}\n`)
    }
    assert.equal(await readFile(join(archive, checksum), "utf8"), expected.join(""))
  }
  assert.equal(stderr, "")
})

test("OPS-004 installation backup omits renderer settings for the base Compose deployment", async t => {
  const { backup } = await installationFixture(t)
  const { stdout } = await backup("base")
  const config = await readFile(join(stdout.trim(), "installation.env"), "utf8")
  const info = await readFile(join(stdout.trim(), "installation-info.txt"), "utf8")
  assert.match(config, /CROSSCLAUSE_LOCAL_CHAT=0/)
  assert.match(config, /^CROSSCLAUSE_ONLINE_RESEARCH=0$/m)
  assert.match(config, /^CROSSCLAUSE_LEGAL_RESEARCH=0$/m)
  assert.match(config, /^CROSSCLAUSE_DISPUTE_SIMULATION=0$/m)
  assert.match(config, /^CROSSCLAUSE_EXPERIENCE_GENERATOR=0$/m)
  assert.match(config, /^CROSSCLAUSE_SEMANTIC_REVIEW=0$/m)
  assert.match(config, /^CROSSCLAUSE_NEGOTIATION=0$/m)
  assert.match(config, /^CROSSCLAUSE_DEAL_CONSISTENCY=0$/m)
  assert.doesNotMatch(config, /CROSSCLAUSE_PDF_IMAGE/)
  assert.match(info, /pdf=false\ncompanies_house=false\n$/)
})

test("OPS-004 inconsistent settings, an ambiguous deployment and a failed dump leave no installation archive", async t => {
  for (const [mode, diagnostic] of [["unsafe", "Could not capture settings"], ["ambiguous", "Could not capture settings"],
    ["invalid-legal", "Could not capture settings"],
    ["invalid-generator", "Could not capture settings"],
    ["invalid-semantic", "Could not capture settings"],
    ["invalid-negotiation", "Could not capture settings"],
    ["invalid-deal", "Could not capture settings"],
    ["invalid-simulation", "Could not capture settings"],
    ["invalid-research", "Could not capture settings"],
    ["dump-failed", "Could not complete the PostgreSQL backup"], ["changed", "The Compose deployment changed during backup"]]) {
    const { backup, destination } = await installationFixture(t)
    await assert.rejects(backup(mode), error => error.code === 1 && error.stderr.includes(diagnostic) && !error.stderr.includes(secret), mode)
    assert.deepEqual(await readdir(destination), [])
  }
})
