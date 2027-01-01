// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// Compare contents rather than commit IDs so the same tree survives a squash merge.
export function cleanTree(root) {
  if (!existsSync(join(root,'.git'))) return null
  const git = (...args) => execFileSync('git',args,{cwd:root, encoding:'utf8'}).trim()
  if (git('status','--porcelain','--untracked-files=no')) return null
  if (git('ls-files','--others','--exclude-standard','--','.',':!.agents/',':!skills-lock.json')) return null
  return git('rev-parse','HEAD^{tree}')
}

const differenceKeys = ['stage','status','state','digest']
const levels = ['none','partial','passed','confirmed']
function evidenceLevel(row) {
  if (row?.confirmed) return 'confirmed'
  return ['partial','passed'].includes(row?.state) ? row.state : 'none'
}

export function compareRows(rows, previous, touchedSuites = new Set()) {
  const byId = new Map(previous?.rows.map(r=>[r.id,r]))
  if (byId.size !== (previous?.rows.length ?? 0)) throw Error('Duplicate historical ID')
  for (const row of rows) {
    const old = byId.get(row.id)
    byId.delete(row.id)
    row.changes = old ? differenceKeys.filter(k=>old[k]!==row[k]) : previous ? ['new'] : []
    if (old && (touchedSuites.has(row.id) || (!previous.commit &&
      (JSON.stringify(old.files)!==JSON.stringify(row.files) || old.counts?.pass!==row.counts?.pass)))) row.changes.push('tests')
    const expected = old?.restore ?? evidenceLevel(old)
    row.regression = row.state!=='retired' && levels.indexOf(evidenceLevel(row)) < levels.indexOf(expected)
    if (row.regression) row.restore = expected
    else delete row.restore
  }
  if (byId.size) throw Error('Missing historical ID '+byId.keys().next().value)
}

function priority(row) {
  if (row.regression) return 0
  if (row.state==='failed') return 1
  if (row.status==='verified' && !row.confirmed) return 2
  return 3
}

export function nextStep(rows) {
  const candidates = rows.filter(r=>!r.confirmed && r.state!=='retired' && (r.stage<='M1' || priority(r)<3))
  // The processing policy in G is a prerequisite for scoped chat in H.
  const order = r => [priority(r),r.stage,r.workPackage,r.id==='OPS-008' ? 0 : 1,r.id].join('|')
  const next = candidates.sort((a,b)=>order(a).localeCompare(order(b)))[0]
  if (!next) return {id:null,action:'Review the pilot walkthrough and remaining manual gates before advancing.'}
  const action = [
    'Reproduce the regression and restore the lost behaviour or evidence.',
    'Diagnose the failing suite and rerun it before new work.',
    'Repair the unsupported verified claim. Recheck the complete acceptance criteria.',
  ][priority(next)] ?? {
    partial:'Compare existing tests with acceptance and reproduce the first uncovered behaviour.',
    untested:'Inspect existing behaviour and add the first acceptance test.',
    stale:'Review changed acceptance against the suite before refreshing evidence.',
    incomplete:'Resolve skipped or missing test outcomes and rerun the suite.',
    passed:'Request independent sign-off against the full acceptance criteria.',
  }[next.state]
  return {id:next.id, action}
}

export function goalSummary(report, previous) {
  const {rows} = report
  const old = new Map(previous?.rows.map(r=>[r.id,r]))
  const ids = predicate => rows.filter(predicate).map(r=>r.id)
  const changed = rows.filter(r=>r.changes.length).map(r=>{
    const before = old.get(r.id)
    const transitions = r.changes.map(k=> k==='digest' ? 'text' : ['new','tests'].includes(k) ? k : k+' '+before[k]+' → '+r[k])
    return r.id+' ('+transitions.join(', ')+')'
  })
  return {
    baseline:previous?.commit ?? previous?.runId ?? null, changed,
    gained:ids(r=>previous && r.confirmed && !old.get(r.id)?.confirmed),
    lost:ids(r=>old.get(r.id)?.confirmed && !r.confirmed),
    regressions:ids(r=>r.regression),
    next:nextStep(rows)
  }
}

export function goalLines({goal,blocked,rows}) {
  const list = ids => ids.join(', ') || 'none'
  const next = rows.find(r=>r.id===goal.next.id)
  return [
    '## Development goal', '',
    'Baseline · '+(goal.baseline ?? 'First observation. No previous comparison available.'),'',
    '- Changes · '+list(goal.changed),
    '- Newly confirmed · '+list(goal.gained),
    '- Lost confirmations · '+list(goal.lost),
    '- Regressions · '+list(goal.regressions),
    '- Blocking checks · '+list(blocked),
    '- Next · '+(next ? next.workPackage+' / '+next.id+' · '+next.title+' ('+next.state+'). ' : '')+goal.next.action,
  ]
}
