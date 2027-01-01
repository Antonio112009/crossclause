// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
import { compareRows, goalLines, goalSummary } from '../goal-tracker.mjs'

const row = (id, extra) => ({id,stage:'M1',workPackage:'G',digest:'a',status:'draft',state:'partial',confirmed:false,...extra})
const verified = {state:'passed',status:'verified',confirmed:true}
function plan(rows,previous,tests) {
  compareRows(rows,previous,tests)
  return goalSummary({rows},previous)
}

test('First observation, repeated observations and edited tests do not claim new product evidence', () => {
  const rows = [row('API-010'),row('OPS-008'),row('UX-001',verified)]
  const first = plan(rows)
  assert.deepEqual(first.changed,[])
  assert.equal(first.baseline,null)
  assert.deepEqual(first.gained,[])
  assert.equal(first.next.id,'OPS-008')
  const prior = {runId:'abc',rows:structuredClone(rows)}
  assert.deepEqual(plan(rows,prior).changed,[])
  const goal = plan(rows,prior,new Set(['API-010']))
  assert.deepEqual(goal.changed,['API-010 (tests)'])
  assert.deepEqual(goal.gained,[])
  assert.match(goalLines({goal,rows,blocked:[]}).join('\n'),/Baseline · abc/)
  assert.throws(()=>plan([],prior),/Missing historical ID/)
})

test('Changes, lost confirmations and missing partial evidence outrank new work', () => {
  const before = {commit:'abc',rows:[row('A-001',verified),row('A-002'),row('A-003')]}
  const rows = [row('A-001',{digest:'b',state:'stale',status:'verified'}),row('A-002',verified),
    row('A-003',{state:'untested'}),row('A-004',{stage:'M0'})]
  const goal = plan(rows,before)
  assert.deepEqual(goal.gained,['A-002'])
  assert.deepEqual(goal.lost,['A-001'])
  assert.deepEqual(goal.regressions,['A-001','A-003'])
  assert.equal(goal.next.id,'A-001')
  assert.match(goal.changed[0],/passed → stale, text/)
  assert.equal(goal.changed.at(-1),'A-004 (new)')
})

test('Repair failures first. Stop for manual review at the pilot boundary', () => {
  const extension = row('A-004',{stage:'M2',state:'untested'})
  assert.equal(plan([row('A-003',verified),extension]).next.id,null)
  assert.equal(plan([row('A-003'),{...extension,state:'failed'}]).next.id,'A-004')
  assert.equal(plan([row('OPS-008'),row('A-003',{stage:'M0'})]).next.id,'A-003')
})

test('Repeated runs retain lost evidence until the original level returns or the item retires', () => {
  let previous = {rows:[row('A-001',verified),row('A-002'),row('A-003',{state:'passed'})]}
  for (let i=0;i<3;i++) {
    const rows = [row('A-001',{state:'passed'}),row('A-002',{state:'untested'}),row('A-003')]
    assert.deepEqual(plan(rows,previous).regressions,['A-001','A-002','A-003'])
    previous = {rows}
  }
  const rows = [row('A-001',verified),row('A-002'),row('A-003',{status:'retired',state:'retired'})]
  assert.deepEqual(plan(rows,previous).regressions,[])
})
