// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)
const deployment = new URL("../../../deploy/systemd/", import.meta.url)
const privateText = "synthetic private contract wording"

async function alertFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "crossclause-backup-alert-"))
  t.after(() => rm(root, { force: true, recursive: true }))
  const config = join(root, "operator home", ".config", "crossclause")
  const stateHome = join(root, "host state")
  const state = join(stateHome, "crossclause-backup")
  await mkdir(config, { recursive: true, mode: 0o700 })
  await copyFile(new URL("backup-alert.sh", deployment), join(config, "backup-alert.sh"))
  return {
    root, config, state, record: join(state, "last-failure"),
    hook: (body, mode = 0o700) => writeFile(join(config, "backup-alert-hook"), `#!/bin/bash\nset -eu\n${body}\n`, { mode }),
    trigger: (result, extra = {}) => run("bash", [join(config, "backup-alert.sh"), join(config, "backup-alert-hook")], {
      env: { ...process.env, XDG_STATE_HOME: stateHome, MONITOR_SERVICE_RESULT: result,
        MONITOR_EXIT_STATUS: privateText, CROSSCLAUSE_AUTH_SECRET: privateText, ...extra },
    }),
  }
}

test("OPS-004 the shipped timer configures one UTC backup per day with catch-up enabled", async () => {
  const timer = await readFile(new URL("crossclause-backup.timer", deployment), "utf8")
  assert.deepEqual(timer.match(/^OnCalendar=.*$/gm), ["OnCalendar=*-*-* 02:15:00 UTC"])
  assert.match(timer, /^Persistent=true$/m)
  assert.match(timer, /^WantedBy=timers\.target$/m)
})

test("OPS-004 a missing marker leaves the host failure alert available without a delivery hook", async t => {
  const fixture = await alertFixture(t)
  const backup = await readFile(new URL("crossclause-backup.service", deployment), "utf8")
  const alert = await readFile(new URL("crossclause-backup-alert.service", deployment), "utf8")
  const marker = /^ExecStartPre=\/usr\/bin\/test -f \$\{CROSSCLAUSE_BACKUP_DIRECTORY\}\/(.+)$/m.exec(backup)?.[1]
  assert(marker)
  assert.match(backup, /^OnFailure=crossclause-backup-alert\.service$/m)
  assert.match(alert, /^SyslogLevel=err$/m)
  assert.match(alert, /^TimeoutStartSec=30s$/m)
  assert.match(alert, /^ExecStart=\/usr\/bin\/bash "%h\/\.config\/crossclause\/backup-alert\.sh" "%h\/\.config\/crossclause\/backup-alert-hook"$/m)
  assert.doesNotMatch(alert, /^EnvironmentFile=/m)
  await assert.rejects(run("test", ["-f", join(fixture.root, "unmounted target", marker)]), { code: 1 })
  const { stdout, stderr } = await fixture.trigger("exit-code")
  const record = await readFile(fixture.record, "utf8")
  assert.match(record, /^unit=crossclause-backup\.service\nfailed_at_utc=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\nresult=exit-code\n$/)
  assert.match(stderr, /Crossclause installation backup failed .*\(exit-code\).*crossclause-backup\.service/)
  assert.equal(stdout, "")
  assert(!record.includes(privateText) && !stderr.includes(privateText))
  assert.equal((await stat(fixture.state)).mode & 0o777, 0o700)
  assert.equal((await stat(fixture.record)).mode & 0o777, 0o600)
  assert.deepEqual(await readdir(fixture.state), ["last-failure"])
})

test("OPS-004 an operator hook receives only the recorded failure and is not called after success", async t => {
  const fixture = await alertFixture(t)
  await fixture.hook(`
[[ -z \${MONITOR_EXIT_STATUS+x} && -z \${CROSSCLAUSE_AUTH_SECRET+x} ]]
cat >> "$(dirname "$0")/delivered"
printf '%s\\n' '${privateText}' >&2
`)
  const first = await fixture.trigger("timeout")
  const recorded = await readFile(fixture.record, "utf8")
  const delivered = join(fixture.config, "delivered")
  assert.match(recorded, /result=timeout\n$/)
  assert.equal(await readFile(delivered, "utf8"), recorded)
  assert(!first.stderr.includes(privateText))

  const successful = await fixture.trigger("success")
  assert.equal(successful.stdout + successful.stderr, "")
  assert.equal(await readFile(delivered, "utf8"), recorded)
  assert.equal(await readFile(fixture.record, "utf8"), recorded)
})

test("OPS-004 a failed hook leaves a sanitised replacement record and reports delivery failure", async t => {
  const fixture = await alertFixture(t)
  await fixture.trigger("exit-code")
  await fixture.hook(`printf '%s\\n' '${privateText}' >&2\nexit 17`)
  await assert.rejects(fixture.trigger(privateText), error => error.code === 1 &&
    error.stderr.includes("backup alert hook failed") && !error.stderr.includes(privateText))
  const updated = await readFile(fixture.record, "utf8")
  assert.match(updated, /result=unknown\n$/)
  assert(!updated.includes(privateText))
  assert.deepEqual(await readdir(fixture.state), ["last-failure"])
})
