// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { runRequirementSuite } from '../run-requirement-suite.mjs'

test('a timed-out suite allows fixture cleanup and terminates an unresponsive descendant', {
  skip: process.platform === 'win32',
}, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'crossclause-suite-timeout-'))
  t.after(() => rm(cwd, {recursive: true, force: true}))
  const runner = [
    "const { spawn } = require('node:child_process')",
    "for (const fixture of process.argv.slice(1)) spawn(process.execPath, ['-e', fixture], {stdio: 'ignore'})",
    "setInterval(() => {}, 1000)",
  ].join('\n')
  const fixture = [
    "const { writeFileSync } = require('node:fs')",
    "const [ready, cleanup] = process.argv[1].split(',')",
    "process.on('SIGTERM', () => {",
    "  if (cleanup === 'cleaned') { writeFileSync(cleanup, ready); process.exit(0) }",
    "  setTimeout(() => { writeFileSync(cleanup, ready); process.exit(0) }, 350)",
    "})",
    "writeFileSync(ready, 'ready')",
    "setInterval(() => {}, 1000)",
  ].join('\n')
  const start = settings => "process.argv[1] = " + JSON.stringify(settings) + '\n' + fixture

  const result = await runRequirementSuite(['-e', runner, start('graceful,cleaned'), start('stubborn,too-late')], {
    cwd, timeout: 1000, cleanupTime: 150,
  })

  assert.equal(result.reason, 'ETIMEDOUT')
  assert.equal(await readFile(join(cwd, 'graceful'), 'utf8'), 'ready')
  assert.equal(await readFile(join(cwd, 'stubborn'), 'utf8'), 'ready')
  assert.equal(await readFile(join(cwd, 'cleaned'), 'utf8'), 'graceful')
  await wait(400)
  await assert.rejects(readFile(join(cwd, 'too-late')), {code: 'ENOENT'})
})

test('suite output stays bounded and overflow fails the suite', async () => {
  const result = await runRequirementSuite(['-e', "process.stdout.write('a'.repeat(2 * 1024 * 1024))"], {timeout: 2000})
  assert.equal(result.reason, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
  assert.equal(result.stdout.length, 1024 * 1024)
})
