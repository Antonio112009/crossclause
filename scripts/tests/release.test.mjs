// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { conventional } from '../check-title.mjs'
import { imageTags, record } from '../release-history.mjs'
import { publicProgress } from '../public-progress.mjs'

test('Squash titles include generated release titles and breaking changes', () => {
  for (const title of ['feat(ui)!: change layout', 'fix: handle retries', 'chore(main): release 0.1.0-alpha.1']) {
    assert(conventional.test(title))
  }
  for (const title of ['update', 'fix(): wrong', 'feat:  ', 'feat: one\ntwo', 'Feat: missing scope']) {
    assert(!conventional.test(title))
  }
})

test('Preview images cannot receive stable aliases', () => {
  const sha = 'a'.repeat(40)
  assert.deepEqual(imageTags('v0.1.0-alpha.1', sha), ['0.1.0-alpha.1','sha-'+sha,'alpha'])
  assert.deepEqual(imageTags('v0.3.0', sha).slice(2), ['preview'])
  assert.deepEqual(imageTags('v1.0.0-rc.2', sha).slice(2), ['rc'])
  assert.deepEqual(imageTags('v1.4.2', sha).slice(2), ['1.4','1','latest'])
  assert.deepEqual(imageTags('edge', sha), ['edge'])
  for (const tag of ['v01.0.0', 'latest', 'v1.0.0-rc.01']) assert.throws(() => imageTags(tag, sha))
})

test('First confirmed release survives regression and recovery', () => {
  const history = new Map()
  const snapshot = (confirmed, state) => publicProgress([{
    id:'DOC-001', workPackage:'C', stage:'M0', path:'draft.md', title:'Write',
    confirmed, state, status:confirmed ? 'verified' : 'draft'
  }]).checklist
  record(history, 'v0.1.0', snapshot(false, 'untested'))
  assert.equal(history.get('DOC-001').introduced, null)
  record(history, 'v0.2.0', snapshot(true, 'passed'))
  record(history, 'v0.2.1', snapshot(false, 'failed'))
  assert.deepEqual(history.get('DOC-001'), { introduced:'v0.2.0', confirmed:false })
  record(history, 'v0.3.0', snapshot(true, 'passed'))
  assert.deepEqual(history.get('DOC-001'), { introduced:'v0.2.0', confirmed:true })
  assert.throws(() => record(new Map(), 'v0.1.0', ''))
  assert.throws(() => record(new Map(), 'v0.1.0', snapshot(false, 'untested').replace('[ ]','[x]')))
})

test('Partial evidence changes the requirement row without changing shared milestones or the badge', () => {
  const requirement = {
    id: 'DOC-001', workPackage: 'C', stage: 'M0', path: 'draft.md', title: 'Write',
    confirmed: false, state: 'untested', status: 'draft',
  }
  const previous = publicProgress([requirement])
  const current = publicProgress([{ ...requirement, state: 'partial' }])
  assert.equal(current.badge, previous.badge)
  assert.equal(current.checklist, previous.checklist.replace('`untested`', '`partial`'))
  assert.match(current.checklist, /\| M0 \| 0 \/ 1 \| 1 \|/)
})
