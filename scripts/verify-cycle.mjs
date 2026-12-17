// SPDX-License-Identifier: AGPL-3.0-only
import { refreshProgress } from './public-progress.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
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
const exec = promisify(execFile)

function suiteWorkers() {
  const value = process.env.CROSSCLAUSE_VERIFY_WORKERS ?? '1'
  if (!/^[1-4]$/.test(value)) throw Error('CROSSCLAUSE_VERIFY_WORKERS must be between 1 and 4.')
  const workers = Number(value)
  if (workers > 1) {
    const expected = process.env.CROSSCLAUSE_EXPECTED_BUILD_ID
    const actual = join(root,'.next','BUILD_ID')
    if (!expected || !existsSync(actual) || read(actual) !== expected) {
      throw Error('Parallel verification requires a matching production build ID.')
    }
  }
  return workers
}

async function evaluate(row) {
  if (row.status === 'retired') return {state:'retired'}
  const dir = join(suites, row.id)
  const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort() : []
  if (!files.length) return {state:'untested'}
  const env = {...process.env, CROSSCLAUSE_REQUIREMENT_ID:row.id}
  delete env.NODE_TEST_CONTEXT
  let result
  let failure
  try {
    result = await exec(process.execPath, [
      '--test', '--test-concurrency=1', '--test-reporter=./scripts/test-results.mjs',
      ...files.map(f => join(dir,f))
    ], {cwd:root, env, encoding:'utf8', timeout:row.id === 'OPS-001' ? 360_000 : 120_000, killSignal:'SIGKILL'})
  } catch (error) {
    failure = error
    result = error
  }
  let counts
  try { counts = JSON.parse(result.stdout) } catch { /* invalid reporter output fails closed */ }
  const details = {files, counts}
  if (failure || !Number.isInteger(counts?.pass) || counts.fail !== 0) {
    if (env.CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS === '1' && result.stderr) {
      process.stderr.write(row.id + '\n' + result.stderr)
    }
    const reason = typeof failure?.code === 'string' ? failure.code : failure?.killed ? 'ETIMEDOUT' : 'suite or reporter error'
    return {...details,state:'failed', reason}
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

async function run(workers) {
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
  const rows = requirements.map(({text,...item}) => ({...item,digest:hash(text)}))
  let next = 0
  async function checkRows() {
    for (let row = rows[next++]; row; row = rows[next++]) {
      Object.assign(row,await evaluate(row))
      row.confirmed = row.status==='verified' && row.state==='passed'
      const old = byId.get(row.id)
      row.changes = old ? ['stage','status','state','digest'].filter(k=>old[k]!==row[k]) : ['new']
      row.regression = Boolean(old && row.state!=='retired' &&
        ((old.state==='passed' && row.state!=='passed') || (old.confirmed && !row.confirmed)))
    }
  }
  const outcomes = await Promise.allSettled(Array.from({length:workers},checkRows))
  const failure = outcomes.find(result=>result.status==='rejected')
  if (failure) throw failure.reason
  rows.sort((a,b)=>a.id.localeCompare(b.id))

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

async function main() {
  if (process.exitCode || (args.length && (args.length!==2 || args[0]!=='--gate' ||
    !['M0','M1','M2','all'].includes(gate)))) {
    throw Error('Invalid specification or arguments. Use --gate M0|M1|M2|all or no arguments.')
  }
  const workers = suiteWorkers()
  mkdirSync(history,{recursive:true})
  const lock = join(output,'cycle.lock')
  writeFileSync(lock,String(process.pid),{flag:'wx'})
  try { await run(workers) } finally { unlinkSync(lock) }
}
try { await main() } catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
