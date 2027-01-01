// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readBaseline } from '../goal-baseline.mjs'
import { publicProgress } from '../public-progress.mjs'

const path = 'docs/requirements/example.md'
const rows = [
  {id:'ABC-001', status:'verified', state:'passed', confirmed:true},
  {id:'ABC-002', status:'implemented', state:'passed', confirmed:false},
  {id:'ABC-003', status:'retired', state:'retired', confirmed:false},
]
const section = row => '<a id="'+row.id.toLowerCase()+'"></a>\n### '+row.id+' · M0 · '+row.status+
  ' · Example\n\nBody\n\n**Acceptance.** Check\n\n**Evidence.** [Suite](test.mjs)\n'
const catalogue = rows.map(section).join('\n')
const { checklist } = publicProgress(rows.map(row => ({...row, stage:'M0', workPackage:'A', title:'Example', path})))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'crossclause-baseline-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  const git = (...args) => execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
  git('init','--quiet','--object-format=sha1')
  mkdirSync(join(root,'docs/requirements'),{recursive:true})
  function snapshot(body=checklist, spec=catalogue) {
    writeFileSync(join(root,path),spec)
    writeFileSync(join(root,'ROADMAP.md'),'<!-- progress:start -->\n'+body+'\n<!-- progress:end -->')
    git('add','.')
    git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',
      'commit','--no-gpg-sign','--quiet','-m','Fixture')
    return git('rev-parse','HEAD')
  }
  return {root,snapshot}
}

test('Baseline uses the supplied commit and preserves unconfirmed passes and retired IDs', t => {
  const {root,snapshot} = fixture(t)
  const commit = snapshot()
  snapshot(checklist.replace('[x]','[ ]'),catalogue.replace('Body','Changed'))
  const digest = createHash('sha256').update('Example\nBody\n\n**Acceptance.** Check').digest('hex')
  assert.deepEqual(readBaseline(root,commit),{commit,rows:rows.map(row => ({...row,stage:'M0',digest}))})
  for (const ref of ['HEAD', '--help', commit.slice(0,12), 'A'.repeat(40), [commit]]) {
    assert.throws(() => readBaseline(root,ref),/Invalid baseline SHA/)
  }
})

test('Baseline rejects inconsistent observations and missing, duplicate or retired checklist items', t => {
  const {root,snapshot} = fixture(t)
  for (const body of [
    checklist.replace('[x]','[ ]'), checklist.replace('1 of 2','2 of 2'),
    checklist.replace('<summary>M0','<summary>M1'), checklist.replace('`verified`','`ready`'),
    checklist.replace('`passed`','`unknown`'), checklist.replace(/^- .*ABC-002.*$/m,''),
    checklist.replace('ABC-002','ABC-001'), checklist.replace('ABC-002','ABC-003'),
    checklist.replace('ABC-002','ABC-999'),
  ]) {
    const commit = snapshot(body)
    assert.throws(() => readBaseline(root,commit),/baseline/i)
  }
  const duplicate = snapshot(checklist,catalogue+section(rows[0]))
  assert.throws(() => readBaseline(root,duplicate),/Invalid baseline ID/)
})
