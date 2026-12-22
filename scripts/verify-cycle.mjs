// SPDX-License-Identifier: AGPL-3.0-only
import { refreshProgress } from './public-progress.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { runRequirementSuite } from './run-requirement-suite.mjs'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { requirements } from './check-requirements.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, '.verification')
const history = join(output, 'history')
const suites = join(root, 'tests/requirements')
const args = process.argv.slice(2)
const read = path => readFileSync(path, 'utf8').trim()
const hash = text => createHash('sha256').update(text).digest('hex')
const cancellation = new AbortController()
const interrupt = signal => cancellation.abort(signal)
const interruptedExitCode = {SIGINT: 130, SIGTERM: 143}

function requireProductionBuild() {
  const expected = process.env.CROSSCLAUSE_EXPECTED_BUILD_ID
  const actual = join(root, '.next', 'BUILD_ID')
  if (!expected || !existsSync(actual) || read(actual) !== expected) {
    throw Error('Verification requires a matching production build ID.')
  }
}

// Browser fixtures build the application themselves unless a matching bundle is named. Build it once for the
// whole local cycle so that suites with several fixtures, such as OPS-005, stay within their time limit.
async function prepareProductionBuild() {
  if (process.env.CROSSCLAUSE_EXPECTED_BUILD_ID || !existsSync(join(root, 'package.json'))) return
  const flags = process.env.CROSSCLAUSE_BROWSER_BUILD_WEBPACK === '1' ? ['build', '--webpack'] : ['build']
  const build = await runRequirementSuite(flags, {
    cwd: root, executable: 'pnpm', signal: cancellation.signal, timeout: 360_000,
    env: {...process.env, NEXT_TELEMETRY_DISABLED: '1'},
  })
  process.stderr.write(build.stdout + build.stderr)
  if (build.reason) throw Error('The production build failed before the requirement suites ran (' + build.reason + ').')
  const buildFile = join(root, '.next', 'BUILD_ID')
  const buildId = existsSync(buildFile) && read(buildFile)
  if (!buildId) throw Error('The production build did not provide a build ID.')
  process.env.CROSSCLAUSE_EXPECTED_BUILD_ID = buildId
}

function suiteWorkers() {
  const value = process.env.CROSSCLAUSE_VERIFY_WORKERS ?? '1'
  if (!/^[1-4]$/.test(value)) throw Error('CROSSCLAUSE_VERIFY_WORKERS must be between 1 and 4.')
  return Number(value)
}

function suiteFiles(row) {
  const dir = join(suites, row.id)
  return row.status !== 'retired' && existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort() : []
}

function validCounts(counts) {
  return counts && ['pass', 'fail', 'skipped'].every(key => Number.isSafeInteger(counts[key]) && counts[key] >= 0)
}

async function observe(row) {
  const files = row.assignedFiles ?? suiteFiles(row)
  const observation = {id:row.id, digest:row.digest, files}
  if (!files.length) return observation
  const dir = join(suites, row.id)
  const env = {...process.env, CROSSCLAUSE_REQUIREMENT_ID:row.id}
  delete env.NODE_TEST_CONTEXT
  const orderedNotifications = row.id === 'COL-005' && env.CROSSCLAUSE_EXPECTED_BUILD_ID
  const retentionSlots = row.id === 'OPS-005' && env.CROSSCLAUSE_EXPECTED_BUILD_ID ? '2' : '1'
  const runner = orderedNotifications
    ? ['./scripts/run-notification-tests.mjs', '2']
    : ['--test', '--test-concurrency=' + retentionSlots, '--test-reporter=./scripts/test-results.mjs']
  const began = performance.now()
  const result = await runRequirementSuite([
    ...runner, ...files.map(file => join(dir,file)),
  ], {cwd:root, env, timeout:row.id === 'OPS-001' ? 360_000 : 120_000, signal:cancellation.signal})
  observation.durationMs = Math.round(performance.now() - began)
  let counts
  try { counts = JSON.parse(result.stdout) } catch { /* invalid reporter output fails closed */ }
  if (validCounts(counts)) observation.counts = counts
  if (result.reason || !observation.counts || counts.fail !== 0) {
    if (env.CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS === '1' && result.stderr) {
      process.stderr.write(row.id + '\n' + result.stderr)
    }
    observation.reason = result.reason ?? 'suite or reporter error'
  }
  return observation
}

function checkObservation(row, observation, expectedFiles) {
  if (observation?.id !== row.id || observation.digest !== row.digest || !Array.isArray(observation.files) ||
    observation.files.length !== expectedFiles.length || expectedFiles.some((file, index) => observation.files[index] !== file)) {
    throw Error('Mismatched verification observation for ' + row.id)
  }
  const {counts, reason, durationMs} = observation
  if (reason !== undefined && (typeof reason !== 'string' || reason.length > 100)) throw Error('Invalid suite error for ' + row.id)
  if (counts !== undefined && !validCounts(counts)) throw Error('Invalid suite counts for ' + row.id)
  if (expectedFiles.length ? !Number.isSafeInteger(durationMs) || durationMs < 0 : durationMs !== undefined) {
    throw Error('Invalid suite duration for ' + row.id)
  }
}

function resultFor(row, observation) {
  checkObservation(row, observation, suiteFiles(row))
  const {files, counts, reason, durationMs} = observation
  if (row.status === 'retired') return {state:'retired'}
  if (!files.length) return {state:'untested'}
  const details = {files, durationMs, ...(counts && {counts:{pass:counts.pass, fail:counts.fail, skipped:counts.skipped}})}
  if (reason || !counts || counts.fail) return {...details,state:'failed', reason:reason || 'suite or reporter error'}
  if (!counts.pass || counts.skipped) return {...details,state:'incomplete'}
  const digest = join(suites, row.id, 'spec.sha256')
  if (!existsSync(digest)) return {...details,state:row.status === 'verified' ? 'stale' : 'partial'}
  return {...details,state:read(digest) === row.digest ? 'passed' : 'stale'}
}

function currentRows() {
  const ids = new Set(requirements.map(r => r.id))
  if (existsSync(suites)) {
    for (const entry of readdirSync(suites, {withFileTypes:true})) {
      if (entry.isDirectory() && !ids.has(entry.name)) throw Error('Unknown requirement suite ' + entry.name)
    }
  }
  return requirements.map(({text, ...item}) => ({...item, digest:hash(text)})).sort((a,b) => a.id.localeCompare(b.id))
}

async function observeRows(rows, workers) {
  const observations = new Map()
  const waiting = [...rows]
  const running = new Map()
  // A suite that reuses another suite's Docker layers starts only after that suite has finished.
  const {runsAfter = {}} = suiteSchedule()
  const blocked = row => running.has(runsAfter[row.id]) || waiting.some(other => other.id === runsAfter[row.id])
  async function checkRows() {
    while (waiting.length && !cancellation.signal.aborted) {
      const index = waiting.findIndex(row => !blocked(row))
      if (index < 0) {
        if (!running.size) throw Error('Suites wait for each other in scripts/suite-seconds.json.')
        await Promise.race(running.values())
        continue
      }
      const [row] = waiting.splice(index, 1)
      const observing = observe(row)
      running.set(row.id, observing)
      try { observations.set(row.id, await observing) } finally { running.delete(row.id) }
    }
  }
  const outcomes = await Promise.allSettled(Array.from({length:workers}, checkRows))
  const failure = outcomes.find(result => result.status === 'rejected')
  if (failure) throw failure.reason
  if (cancellation.signal.aborted) throw Error('Verification interrupted.')
  return observations
}

function workflowIdentity() {
  const {GITHUB_RUN_ID:workflowRun, GITHUB_SHA:commit} = process.env
  if (!/^\d+$/.test(workflowRun ?? '') || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
    throw Error('A GitHub Actions run and exact commit are required for grouped verification.')
  }
  return {workflowRun, commit}
}

function suiteSchedule() {
  return JSON.parse(read(join(root, 'scripts/suite-seconds.json')))
}

// Hosted runner times decide only which group runs a suite. The split must depend on the checkout alone, because
// the combining job repeats it to check that every suite ran exactly once.
function balancedGroups(rows, total) {
  const {seconds, firstGroupSeconds, unmeasuredSeconds, runsAfter = {}} = suiteSchedule()
  const groups = Array.from({length:total}, (_, index) => ({seconds:index ? 0 : firstGroupSeconds, rows:[]}))
  const notification = rows.find(row => row.id === 'COL-005')
  const notificationFiles = notification ? suiteFiles(notification) : []
  for (const [index, group] of groups.entries()) {
    const assignedFiles = notificationFiles.filter((_file, position) => position % total === index)
    if (!assignedFiles.length) continue
    group.rows.push({...notification, assignedFiles})
    group.seconds += (seconds['COL-005'] ?? unmeasuredSeconds) * assignedFiles.length / notificationFiles.length
  }
  const withSuite = rows.filter(row => suiteFiles(row).length)
  groups[0].rows.push(...rows.filter(row => !withSuite.includes(row)))
  const expected = row => seconds[row.id] ?? unmeasuredSeconds
  const partitioned = withSuite.filter(row => row !== notification)
  const follows = row => partitioned.some(earlier => earlier.id === runsAfter[row.id])
  // A suite that reuses another suite's Docker layers stays on the same runner and starts after it.
  const longestFirst = partitioned.filter(row => !follows(row)).map(row => {
    const together = [row, ...partitioned.filter(later => runsAfter[later.id] === row.id)]
    return {together, time:together.reduce((sum, member) => sum + expected(member), 0)}
  }).sort((a, b) => b.time - a.time)
  for (const {together, time} of longestFirst) {
    const group = groups.reduce((lightest, candidate) => candidate.seconds < lightest.seconds ? candidate : lightest)
    group.rows.push(...together)
    group.seconds += time
  }
  return groups
}

function groupWork(rows, group, total) {
  return balancedGroups(rows, total)[group - 1].rows
}

async function writeGroup(rows, group, total, directory) {
  const identity = workflowIdentity()
  requireProductionBuild()
  const included = groupWork(rows, group, total)
  const started = new Date().toISOString()
  const observed = await observeRows(included, suiteWorkers())
  const observations = included.map(row => observed.get(row.id))
  mkdirSync(directory, {recursive:true})
  writeFileSync(join(directory, 'group-' + group + '.json'),
    JSON.stringify({...identity, group, total, started, observations}) + '\n', {flag:'wx'})
  if (observations.some(observation => observation.reason)) process.exitCode = 1
}

function combineNotificationPartitions(earlier, later) {
  const counts = earlier.counts && later.counts && {
    pass:earlier.counts.pass + later.counts.pass,
    fail:earlier.counts.fail + later.counts.fail,
    skipped:earlier.counts.skipped + later.counts.skipped,
  }
  return {...earlier, files:[...earlier.files, ...later.files].sort(), counts,
    durationMs:earlier.durationMs + later.durationMs, reason:earlier.reason ?? later.reason}
}

function readGroups(rows, total, directory) {
  const {workflowRun, commit} = workflowIdentity()
  const files = Array.from({length:total}, (_, index) => 'group-' + (index + 1) + '.json')
  const available = readdirSync(directory).sort()
  if (available.length !== files.length || files.some((file, index) => file !== available[index])) {
    throw Error('Verification groups are missing or unexpected.')
  }
  const observations = new Map()
  let started = new Date().toISOString()
  for (const [index, file] of files.entries()) {
    const group = index + 1
    const result = JSON.parse(read(join(directory, file)))
    const included = groupWork(rows, group, total)
    if (result?.workflowRun !== workflowRun || result.commit !== commit || result.group !== group || result.total !== total ||
      !Array.isArray(result.observations) || result.observations.length !== included.length ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(result.started ?? '') || !Number.isFinite(Date.parse(result.started))) {
      throw Error('Invalid verification group ' + group)
    }
    if (result.started < started) started = result.started
    for (const [rowIndex, row] of included.entries()) {
      let observation = result.observations[rowIndex]
      checkObservation(row, observation, row.assignedFiles ?? suiteFiles(row))
      if (row.assignedFiles && observation.counts?.pass === 0 && !observation.counts.skipped && !observation.reason) {
        observation = {...observation, reason:'Notification partition produced no labelled results'}
      }
      const earlier = observations.get(row.id)
      observations.set(row.id, earlier ? combineNotificationPartitions(earlier, observation) : observation)
    }
  }
  return {observations, started, source:{workflowRun, commit}}
}

function publish(file, content) {
  const target = join(output,file)
  const tmp = target+'.'+randomUUID()
  writeFileSync(tmp,content,{flag:'wx'})
  renameSync(tmp,target)
}

async function run(rows, gate, workers, groups) {
  const prior = readdirSync(history).filter(f=>f.endsWith('.json')).sort().at(-1)
  const previous = prior ? JSON.parse(read(join(history,prior))) : null
  const byId = new Map(previous?.rows.map(r=>[r.id,r]))
  const ids = new Set(rows.map(row => row.id))
  for (const id of byId.keys()) if (!ids.has(id)) throw Error('Missing historical ID '+id)
  const started = groups?.started ?? new Date().toISOString()
  const observations = groups?.observations ?? await observeRows(rows, workers)
  const runId = started.replaceAll(':','-')+'-'+randomUUID()
  for (const row of rows) {
    Object.assign(row, resultFor(row, observations.get(row.id)))
    row.confirmed = row.status==='verified' && row.state==='passed'
    const old = byId.get(row.id)
    row.changes = old ? ['stage','status','state','digest'].filter(k=>old[k]!==row[k]) : ['new']
    row.regression = Boolean(old && row.state!=='retired' &&
      ((old.state==='passed' && row.state!=='passed') || (old.confirmed && !row.confirmed)))
  }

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
    gate,summary,blocked:blocked.map(r=>r.id),rows,...(groups && {source:groups.source})}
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
      (r.regression?'REGRESSION ':'')+r.changes.join(', ')].join(' | ')+' |'),
    '', '## Longest suites', '', '| ID | Seconds |', '| --- | ---: |',
    ...rows.filter(r=>r.durationMs !== undefined).sort((a,b)=>b.durationMs-a.durationMs).slice(0,15)
      .map(r=>'| '+r.id+' | '+Math.round(r.durationMs/1000)+' |'), ''
  ].join('\n')
  refreshProgress(root,rows)
  publish('history/'+runId+'.json',json)
  publish('latest.json',json)
  publish('latest.md',md)
  console.log(runId,summary.all,blocked.length+' blocking items')
  if (blocked.length) process.exitCode = 1
}

async function main() {
  if (process.exitCode) throw Error('Invalid requirements catalogue.')
  const [mode, first, second, third] = args
  const outputGroup = mode === '--group' && args.length === 4 && /^[1-6]$/.test(first) &&
    /^[2-6]$/.test(second) && Number(first) <= Number(second) && third
  const combineGroups = mode === '--combine-groups' && args.length === 3 && /^[2-6]$/.test(first) && second
  const gate = mode === '--gate' && args.length === 2 && ['M0','M1','M2','all'].includes(first) ? first : null
  if (args.length && !outputGroup && !combineGroups && !gate) {
    throw Error('Invalid arguments. Use --gate M0|M1|M2|all or no arguments. GitHub Actions may use --group or --combine-groups.')
  }
  const rows = currentRows()
  if (outputGroup) return writeGroup(rows, Number(first), Number(second), third)
  const groups = combineGroups ? readGroups(rows, Number(first), second) : null
  const workers = groups ? 1 : suiteWorkers()
  mkdirSync(history,{recursive:true})
  const lock = join(output,'cycle.lock')
  writeFileSync(lock,String(process.pid),{flag:'wx'})
  try {
    if (!groups) {
      await prepareProductionBuild()
      if (workers > 1 || process.env.CROSSCLAUSE_EXPECTED_BUILD_ID) requireProductionBuild()
    }
    await run(rows, gate, workers, groups)
  } finally { unlinkSync(lock) }
}
process.on('SIGINT', interrupt)
process.on('SIGTERM', interrupt)
try { await main() } catch (error) {
  console.error(error.message)
  process.exitCode = interruptedExitCode[cancellation.signal.reason] ?? 2
} finally {
  process.off('SIGINT', interrupt)
  process.off('SIGTERM', interrupt)
}
