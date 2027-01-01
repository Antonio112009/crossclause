// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { promisify } from 'node:util'
import { goalWindow } from '../goal-window.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'crossclause-window-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  execFileSync('git', ['init','-q','-b','test/window'], {cwd:root})
  return root
}

const action = ['checkpoint','OPS-008','verify','Check denial on the new branch']

test('A repeated start never extends the deadline. Expiry and stop survive subsequent calls', t => {
  const root = fixture(t)
  let now = Date.parse('2027-01-01T12:00:00Z')
  const run = (...args) => goalWindow(root, args, () => now)
  assert.equal(run('status').state, 'missing')
  assert.throws(() => run(...action), /No active/)
  const start = run('start','24')
  assert.equal(start.deadline, '2027-01-02T12:00:00.000Z')
  now = Date.parse(start.deadline) - 1
  assert.deepEqual(run('start','12','--new'), start)
  const {checkpoint} = run(...action)
  assert.equal(checkpoint.branch,'test/window')
  assert.equal(checkpoint.timestamp,'2027-01-02T11:59:59.999Z')
  assert.deepEqual(run('status',start.startedAt).checkpoint, checkpoint)
  now++
  assert.equal(run('status').state,'expired')
  now--
  assert.throws(() => run('status'), /clock/)
  now++
  assert.throws(() => run(...action), /No active/)
  assert.throws(() => run('start','24'), /--new/)
  assert.equal(run('start','1','--new').checkpoint,null)
  assert.throws(() => run('status',start.startedAt), /Different/)
  assert.equal(run('stop').state,'stopped')
  assert.throws(() => run('start','1'), /--new/)
  assert.throws(() => run(...action), /No active/)
  assert.deepEqual(run('history').map(e => e.type), ['start','checkpoint','expired','start','stop'])
  now--
  assert.throws(() => run('status'), /clock/)
})

test('Bad commands, credential-like notes and malformed history cannot start or corrupt a window', t => {
  const root = fixture(t)
  const run = (...args) => goalWindow(root,args)
  for (const hours of ['0','25','1.5','24h','-1']) assert.throws(() => run('start',hours))
  assert.throws(() => run('restart'))
  run('start','1')
  for (const note of ['','a\nb','token=example','x'.repeat(241)]) assert.throws(() => run(...action.slice(0,3),note))
  assert.throws(() => run('checkpoint','missing','check','Test'))
  assert.equal(run('history').length,1)
  const dir = join(root,'.verification','goal-window')
  assert.equal(statSync(dir).mode & 0o077,0)
  const db = new DatabaseSync(join(dir,'journal.sqlite'))
  db.exec("INSERT INTO events(entry) VALUES ('{}')")
  db.close()
  assert.throws(() => run('status'), /Invalid journal/)
  assert.throws(() => run('start','1','--new'), /Invalid journal/)
})

test('Concurrent CLI triggers retain each checkpoint and expose a failing status outside the window', async t => {
  const root = fixture(t)
  const script = join(root,'scripts','goal-window.mjs')
  mkdirSync(join(root,'scripts'))
  copyFileSync(join(import.meta.dirname,'..','goal-window.mjs'),script)
  const cli = async (...args) => JSON.parse((await promisify(execFile)(process.execPath,[script,...args])).stdout)
  await assert.rejects(cli('status'), {code:1})
  const [a,b] = await Promise.all([cli('start','1'),cli('start','2')])
  assert.deepEqual(a,b)
  assert.match(a.notice,/does not schedule/)
  const start = ['checkpoint','OPS-008','review']
  await Promise.all([cli(...start,'First'),cli(...start,'Second')])
  const history = await cli('history')
  assert.equal(history.length,3)
  assert.deepEqual(history.slice(1).map(e => e.next).sort(),['First','Second'])
  assert.equal((await cli('status',a.startedAt)).state,'active')
  await cli('stop')
  await assert.rejects(cli('status'), {code:1})
})
