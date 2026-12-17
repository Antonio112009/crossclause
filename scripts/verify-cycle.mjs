// SPDX-License-Identifier: AGPL-3.0-only
import { refreshProgress } from './public-progress.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { requirements } from './check-requirements.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, '.verification')
const history = join(output, 'history')
const suites = join(root, 'tests/requirements')
const args = process.argv.slice(2)
const gate = args[1] ?? null
const read = path => readFileSync(path, 'utf8').trim()
const hash = text => createHash('sha256').update(text).digest('hex')

function evaluate(row) {
  if (row.status === 'retired') return {state:'retired'}
  const dir = join(suites, row.id)
  const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort() : []
  if (!files.length) return {state:'untested'}
  const env = {...process.env, CROSSCLAUSE_REQUIREMENT_ID:row.id}
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, [
    '--test', '--test-reporter=./scripts/test-results.mjs',
    ...files.map(f => join(dir,f))
  ], {cwd:root, env, encoding:'utf8', timeout:120000, killSignal:'SIGKILL'})
  let counts
  try { counts = JSON.parse(result.stdout) } catch { /* invalid reporter output fails closed */ }
  const details = {files, counts}
  if (result.status !== 0 || !Number.isInteger(counts?.pass) || counts.fail !== 0) {
    if (env.CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS === '1' && result.stderr) {
      process.stderr.write(row.id + '\n' + result.stderr)
    }
    return {...details,state:'failed', reason:result.error?.code ?? 'suite or reporter error'}
  }
  if (!counts.pass || counts.skipped) return {...details,state:'incomplete'}
  const digest = join(dir,'spec.sha256')
  if (!existsSync(digest)) return {...details,state:row.status === 'verified' ? 'stale' : 'partial'}
  return {...details,state:read(digest) === row.digest ? 'passed' : 'stale'}
}

function publish(file, content) {
  const target = join(output,file)
  const tmp = target+'.'+randomUUID()
  writeFileSync(tmp,content,{flag:'wx'})
  renameSync(tmp,target)
}

function run() {
  const started = new Date().toISOString()
  const runId = started.replaceAll(':','-')+'-'+randomUUID()
  const prior = readdirSync(history).filter(f=>f.endsWith('.json')).sort().at(-1)
  const previous = prior ? JSON.parse(read(join(history,prior))) : null
  const byId = new Map(previous?.rows.map(r=>[r.id,r]))
  const ids = new Set(requirements.map(r=>r.id))
  for (const id of byId.keys()) if (!ids.has(id)) throw Error('Missing historical ID '+id)
  if (existsSync(suites)) {
    for (const entry of readdirSync(suites,{withFileTypes:true})) {
      if (entry.isDirectory() && !ids.has(entry.name)) throw Error('Unknown requirement suite '+entry.name)
    }
  }
  const rows = requirements.map(({text,...item}) => {
    const row = {...item,digest:hash(text)}
    Object.assign(row,evaluate(row))
    row.confirmed = row.status==='verified' && row.state==='passed'
    const old = byId.get(row.id)
    row.changes = old ? ['stage','status','state','digest'].filter(k=>old[k]!==row[k]) : ['new']
    row.regression = Boolean(old && row.state!=='retired' &&
      ((old.state==='passed' && row.state!=='passed') || (old.confirmed && !row.confirmed)))
    return row
  }).sort((a,b)=>a.id.localeCompare(b.id))

  const active = rows.filter(r=>r.state!=='retired')
  const blocked = active.filter(r=>r.state==='failed' || r.regression ||
    (r.status==='verified' && !r.confirmed) ||
    (gate && (gate==='all' || r.stage<=gate) && !r.confirmed))
  const summary = Object.fromEntries(['M0','M1','M2','all'].map(stage=>{
    const group = active.filter(r=>stage==='all' || r.stage===stage)
    return [stage,{active:group.length,confirmed:group.filter(r=>r.confirmed).length,
      partial:group.filter(r=>r.state==='partial').length,untested:group.filter(r=>r.state==='untested').length,
      failed:group.filter(r=>r.state==='failed').length}]
  }))
  const report = {runId,started,finished:new Date().toISOString(),previous:previous?.runId ?? null,
    gate,summary,blocked:blocked.map(r=>r.id),rows}
  const json = JSON.stringify(report,null,2)+'\n'
  const md = [
    '# Crossclause verification', '', 'Run '+runId, '',
    (gate ? 'Gate '+gate : 'Development cycle')+' · '+blocked.length+' blocking items · '+summary.all.confirmed+' of '+active.length+' confirmed',
    '', 'A clean development cycle may still have untested requirements. See the [verification guide](../docs/verification.md).','',
    '| Stage | Active | Confirmed | Partial evidence | Untested | Failed |','| --- | ---: | ---: | ---: | ---: | ---: |',
    ...Object.entries(summary).map(([m,s])=>'| '+[m,s.active,s.confirmed,s.partial,s.untested,s.failed].join(' | ')+' |'),
    '', '## Requirements', '', '| ID | Action | Stage | Declared | Observed | Confirmed | Changes |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(r=>'| ['+r.id+'](../'+r.path+'#'+r.id.toLowerCase()+') | '+[
      r.title.replaceAll('|','&#124;'),r.stage,r.status,r.state,r.confirmed?'yes':'no',
      (r.regression?'REGRESSION ':'')+r.changes.join(', ')].join(' | ')+' |'), ''
  ].join('\n')
  refreshProgress(root,rows)
  publish('history/'+runId+'.json',json)
  publish('latest.json',json)
  publish('latest.md',md)
  console.log(runId,summary.all,blocked.length+' blocking items')
  if (blocked.length) process.exitCode = 1
}

function main() {
  if (process.exitCode || (args.length && (args.length!==2 || args[0]!=='--gate' ||
    !['M0','M1','M2','all'].includes(gate)))) {
    throw Error('Invalid specification or arguments. Use --gate M0|M1|M2|all or no arguments.')
  }
  mkdirSync(history,{recursive:true})
  const lock = join(output,'cycle.lock')
  writeFileSync(lock,String(process.pid),{flag:'wx'})
  try { run() } finally { unlinkSync(lock) }
}
try { main() } catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
