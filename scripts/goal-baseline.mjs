// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { requirementDigest, requirementSections } from './requirement-sections.mjs'

// The parent snapshot supplies historical observations only. Never execute its scripts.
export function readBaseline(root, commit) {
  assert(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit), 'Invalid baseline SHA')
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], {cwd:root, encoding:'utf8'})
  assert.equal(git('show', '--no-patch', '--no-notes', '--format=%H', commit+'^{commit}').trim(), commit, 'Invalid baseline commit')
  const read = path => git('show', '--no-textconv', commit+':'+path).replaceAll('\r\n','\n')
  const files = git('ls-tree', '-rz', '--name-only', commit, '--', 'docs/requirements/').split('\0')
  const catalogue = new Map()
  for (const path of files.filter(path => path.endsWith('.md') && !path.endsWith('/README.md'))) {
    const raw = read(path)
    const sections = requirementSections(raw)
    const anchors = [...raw.matchAll(/<a id="([^"]+)"><\/a>/g)]
    assert(sections.length && sections.length === anchors.length, 'Invalid baseline sections in '+path)
    for (const [index, section] of sections.entries()) {
      const heading = /^([A-Z]+-\d{3}) · (M[012]) · (draft|ready|implemented|verified|retired) · .+/.exec(section)
      assert(heading, 'Invalid baseline heading in '+path)
      const [,id,stage,status] = heading
      assert(!catalogue.has(id) && anchors[index][1] === id.toLowerCase(), 'Invalid baseline ID '+id)
      catalogue.set(id,{id,stage,status,digest:requirementDigest(section)})
    }
  }

  const parts = read('ROADMAP.md').split(/<!-- progress:(start|end) -->/)
  assert(parts.length === 5 && parts[1] === 'start' && parts[3] === 'end', 'Invalid baseline progress section')
  const checklist = parts[2]
  let stage
  for (const line of checklist.split('\n')) {
    if (line.startsWith('<summary>')) stage = /^<summary>(M[012]) · /.exec(line)?.[1]
    if (line === '</details>') stage = undefined
    if (!line.startsWith('- [')) continue
    const item = /^- \[([ x])\] \[([A-Z]+-\d{3})\].* · `([a-z]+)` · `(untested|incomplete|partial|stale|failed|passed)`$/.exec(line)
    assert(item, 'Malformed baseline checklist item')
    const [,tick,id,status,state] = item
    const row = catalogue.get(id)
    assert(row && !row.state && row.status !== 'retired', 'Unexpected or duplicate baseline item '+id)
    assert(row.status === status && row.stage === stage, 'Baseline catalogue mismatch for '+id)
    row.state = state
    row.confirmed = status === 'verified' && state === 'passed'
    assert.equal(tick === 'x', row.confirmed, 'Invalid baseline evidence for '+id)
  }
  const rows = [...catalogue.values()].sort((a,b) => a.id.localeCompare(b.id))
  for (const row of rows) {
    if (row.status === 'retired') Object.assign(row,{state:'retired',confirmed:false})
    assert(row.state, 'Missing baseline checklist item '+row.id)
  }
  const active = rows.filter(row => row.state !== 'retired')
  const totals = [...checklist.matchAll(/\*\*(\d+) of (\d+) requirements verified\.\*\*/g)]
  assert(active.length && totals.length === 1 && Number(totals[0][2]) === active.length &&
    Number(totals[0][1]) === active.filter(row => row.confirmed).length, 'Invalid baseline totals')
  return {commit,rows}
}

export function changedSuites(root, commit) {
  assert(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit), 'Invalid baseline SHA')
  const files = execFileSync('git', ['diff','--no-renames','--name-only','-z',commit,'HEAD','--','tests/requirements/'],
    {cwd:root, encoding:'utf8'})
  return new Set(files.split('\0').filter(Boolean).map(path=>path.split('/')[2]))
}
