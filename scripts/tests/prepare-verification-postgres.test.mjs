// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const script = fileURLToPath(new URL("../prepare-verification-postgres.sh", import.meta.url))
const reference = spawnSync("bash", [script], { encoding: "utf8" })
assert.equal(reference.status, 0)
const image = reference.stdout.trim()
assert.match(image, /^docker\.io\/library\/postgres:[^\s]+@sha256:[0-9a-f]{64}$/)

function prepare(t, { cached = false, successAt = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), "crossclause-image-fixture-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const history = join(dir, "history")
  if (cached) writeFileSync(join(dir, "ready"), "")
  writeFileSync(join(dir, "docker"), [
    "#!/usr/bin/env bash",
    'printf "%s\\n" "$*" >> "$CROSSCLAUSE_IMAGE_FIXTURE/history"',
    'if [[ "$1" == image ]]; then [[ -f "$CROSSCLAUSE_IMAGE_FIXTURE/ready" ]]; exit; fi',
    'if [[ "$1" != pull ]]; then exit 2; fi',
    'attempt=$(grep -c "^pull " "$CROSSCLAUSE_IMAGE_FIXTURE/history")',
    'if [[ "$attempt" -ne "$CROSSCLAUSE_IMAGE_SUCCEEDS_AT" ]]; then exit 1; fi',
    'touch "$CROSSCLAUSE_IMAGE_FIXTURE/ready"',
  ].join("\n"), { mode: 0o700 })
  writeFileSync(join(dir, "sleep"), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o700 })
  const result = spawnSync("bash", [script, "--prepare"], { encoding: "utf8", env: {
    ...process.env, PATH: dir + delimiter + process.env.PATH,
    CROSSCLAUSE_IMAGE_FIXTURE: dir, CROSSCLAUSE_IMAGE_SUCCEEDS_AT: String(successAt),
  } })
  return { result, calls: readFileSync(history, "utf8").trim().split("\n") }
}

test("the prepared PostgreSQL image is already available by its pinned reference", t => {
  const { result, calls } = prepare(t, { cached: true })
  assert.equal(result.status, 0)
  assert.deepEqual(calls, ["image inspect " + image])
})

test("a PostgreSQL pull is retried and the exact downloaded image is checked", t => {
  const { result, calls } = prepare(t, { successAt: 2 })
  assert.equal(result.status, 0)
  assert.deepEqual(calls, ["image inspect " + image, "pull " + image, "pull " + image, "image inspect " + image])
})

test("an unavailable PostgreSQL image fails preparation after three failed attempts", t => {
  const { result, calls } = prepare(t, {})
  assert.equal(result.status, 1)
  assert.deepEqual(calls, ["image inspect " + image, ...Array(3).fill("pull " + image)])
})
