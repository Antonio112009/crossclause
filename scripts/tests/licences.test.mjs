// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { hasProject, inspect } from '../check-licences.mjs'

const pkg = { name: 'sample', versions: ['1.0.0', '1.1.0'] }
const approval = {
  name: pkg.name, version: '1.0.0', license: 'MPL-2.0',
  reason: 'Reviewed fixture', review: 'https://example.org/review', expires: '2027-01-01'
}

test('Only a documentation checkout can skip the pnpm scan', () => {
  assert.equal(hasProject(['README.md']), false)
  const files = ['pnpm-lock.yaml', 'package.json']
  assert.equal(hasProject(files), true)
  for (const invalid of [['package.json'], ['pnpm-lock.yaml'], ['yarn.lock'], [...files, 'child/package.json']]) {
    assert.throws(() => hasProject(invalid))
  }
})

test('Every reported version receives a decision, including transitive packages', () => {
  const report = { MIT: [pkg], Unknown: [{ name: 'child', versions: ['2'] }], 'MIT OR ISC': [pkg] }
  assert.deepEqual(inspect(report, []).map(row => row.status),
    ['allowed', 'allowed', 'blocked', 'review', 'review'])
})

test('Exceptions are scoped to one package, version, licence and review period', () => {
  const report = { 'MPL-2.0': [pkg, { ...pkg, name: 'other' }], 'GPL-3.0-only': [pkg] }
  const check = (entries, date = '2026-12-01') => inspect(report, entries, date)
  assert.deepEqual(check([approval]).map(row => row.status),
    ['exception', 'review', 'review', 'review', 'review', 'review'])
  assert.throws(() => check([approval], approval.expires))
  assert.throws(() => check([{ ...approval, reason: '' }]))
  assert.equal(inspect({ UNLICENSED: [pkg] }, [{ ...approval, license: 'UNLICENSED' }],
    '2026-12-01')[0].status, 'blocked')
})

test('Malformed reports fail closed', () => {
  for (const invalid of [null, [], { MIT: [] }, { MIT: [{}] }, { MIT: [{ ...pkg, versions: [] }] }]) {
    assert.throws(() => inspect(invalid, []))
  }
})
