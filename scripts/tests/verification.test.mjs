// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(),'crossclause-cycle-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  cpSync(fileURLToPath(new URL('../',import.meta.url)),join(cwd,'scripts'),{recursive:true})
  const put = (path,body) => writeFileSync(join(cwd,path),body)
  for(const name of ['README','AGENTS','CLAUDE','CONTRIBUTING']) put(name+'.md','')
  mkdirSync(join(cwd,'docs/requirements'),{recursive:true})
  mkdirSync(join(cwd,'tests/requirements/ABC-001'),{recursive:true})
  put('docs/requirements/README.md','| ABC | [Test](one.md) |')
  const spec = (status='draft',criteria='Example')=>put('docs/requirements/one.md',
    '<a id="abc-001"></a>\n### ABC-001 · M0 · '+status+' · Example\n\nBody\n\n**Acceptance.** '+criteria+'\n'+
    (status==='verified'?'\n**Evidence.** [Tests](../../tests/requirements/ABC-001/unit.test.mjs)\n':''))
  spec()
  const run = (expected=0,...args)=>{
    const r=spawnSync(process.execPath,['scripts/verify-cycle.mjs',...args],{cwd,encoding:'utf8'})
    assert.equal(r.status,expected,r.stdout+r.stderr)
    if(expected!==2) return JSON.parse(readFileSync(join(cwd,'.verification/latest.json'))).rows[0]
  }
  const suite = body=>put('tests/requirements/ABC-001/unit.test.mjs',"import { test } from 'node:test'\n"+body)
  return {run,spec,put,suite,cwd}
}

test('Status replays observed evidence only on the same clean tree and rejects stale or incomplete input',t=>{
  const {cwd,run,put,suite}=fixture(t)
  const git = (...args)=>execFileSync('git',args,{cwd,encoding:'utf8'})
  const save = ()=>{
    git('add','.')
    git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','--quiet','--no-gpg-sign','-m','Fixture')
  }
  const status = expected=>{
    const result=spawnSync(process.execPath,['scripts/verify-cycle.mjs','--status'],{cwd,encoding:'utf8'})
    assert.equal(result.status,expected,result.stdout+result.stderr)
    return result.stdout
  }
  git('init','-q')
  put('.gitignore','.verification/\n')
  suite("test('ABC-001 works',()=>{})")
  save()
  status(2)
  run()
  assert.match(status(0),/ABC-001 .*partial/)
  const failed = spawnSync(process.execPath,['scripts/verify-cycle.mjs'],{
    cwd,env:{...process.env,CROSSCLAUSE_EXPECTED_BUILD_ID:'missing'}
  })
  assert.equal(failed.status,2)
  status(2)
  run()
  status(0)
  put('.verification/cycle.lock','locked')
  status(2)
  rmSync(join(cwd,'.verification/cycle.lock'))
  run(1,'--gate','M0')
  assert.match(status(1),/Blocking checks · ABC-001/)
  const report=JSON.parse(readFileSync(join(cwd,'.verification/latest.json')))
  put('.verification/latest.json',JSON.stringify({...report,rows:[]}))
  status(2)
  report.rows[0].confirmed=true
  put('.verification/latest.json',JSON.stringify(report))
  status(2)
  run()
  status(0)
  put('new-file','untracked')
  status(2)
  save()
  status(2)
  run()
  put('new-file','dirty')
  status(2)
})

test('approval, milestone gate, regression, recovery and changed acceptance',t=>{
  const {run,spec,put,suite,cwd}=fixture(t)
  const initial=run(1,'--gate','M0')
  assert.equal(initial.state,'untested')
  suite("test('ABC-001 works',()=>{})")
  const partial=run()
  assert.equal(partial.state,'partial')
  assert.equal(partial.confirmed,false)
  put('tests/requirements/ABC-001/spec.sha256',initial.digest)
  assert.equal(run().confirmed,false)
  spec('verified')
  assert.equal(run(0,'--gate','all').confirmed,true)
  suite("test('ABC-001 fails',()=>{throw Error('failure')})")
  assert.equal(run(1).regression,true)
  suite("test('ABC-001 works',()=>{})")
  assert.equal(run().confirmed,true)
  spec('verified','Different')
  assert.equal(run(1).state,'stale')
  assert.equal(readdirSync(join(cwd,'.verification/history')).length,7)
})

test('partial evidence is visible and cannot satisfy a gate or support a verified claim',t=>{
  const {cwd,put,spec,suite,run}=fixture(t)
  const markers='<!-- progress:start -->\n<!-- progress:end -->'
  put('README.md',markers)
  put('ROADMAP.md',markers)
  put('docs/roadmap.md','| A · Example | None | ABC-001 | Proof |')
  suite("test('ABC-001 exercises working behaviour',()=>{})")
  assert.equal(run(1,'--gate','M0').state,'partial')
  const roadmap=readFileSync(join(cwd,'ROADMAP.md'),'utf8')
  assert.match(roadmap,/\| M0 \| 0 \/ 1 \| 1 \|/)
  assert.match(roadmap,/\[ABC-001\].*`draft` · `partial`/)
  assert.match(readFileSync(join(cwd,'.verification/latest.md'),'utf8'),/\| M0 \| 1 \| 0 \| 1 \| 0 \| 0 \|/)
  spec('verified')
  assert.equal(run(1).state,'stale')
})

test('empty, skipped, todo and mislabelled tests cannot pass',t=>{
  const {suite,run}=fixture(t)
  for (const body of ['', "test.skip('ABC-001 ignored',()=>{})","test.todo('ABC-001 todo')",
    "test('Other',()=>{})","test('ABC-001 ok',()=>{});test.skip('ABC-001 skipped',()=>{})"]) {
    suite(body)
    assert.equal(run(1,'--gate','M0').state,'incomplete')
  }
})

test('diagnostics show an independent finished scenario while an earlier scenario is still running', async t => {
  const {cwd,put} = fixture(t)
  const directory = 'tests/requirements/ABC-001'
  put(directory + '/a.test.mjs', `import {test} from 'node:test'
import {existsSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
test('ABC-001 waits for the diagnostic', async () => {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (existsSync('diagnostic-seen')) return
    await wait(25)
  }
  throw Error('The independent result was not reported during execution')
})`)
  put(directory + '/b.test.mjs', `import {test} from 'node:test'
test('ABC-001 completes independently', () => {})`)
  const env = {...process.env, CROSSCLAUSE_REQUIREMENT_ID: 'ABC-001', CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS: '1'}
  delete env.NODE_TEST_CONTEXT
  const child = spawn(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=./scripts/test-results.mjs',
    directory + '/a.test.mjs', directory + '/b.test.mjs'], {
    cwd, env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let diagnostics = ''
  let results = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { results += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => {
    diagnostics += chunk
    if (diagnostics.includes('Passed ABC-001 completes independently')) put('diagnostic-seen', '')
  })
  const [status] = await once(child, 'close')
  assert.equal(status, 0, diagnostics)
  assert.deepEqual(JSON.parse(results), {pass:2, fail:0, skipped:0})
  assert.match(diagnostics, /Started ABC-001 waits for the diagnostic/)
  assert.match(diagnostics, /Passed ABC-001 completes independently \(\d+ ms\)[\s\S]+Passed ABC-001 waits for the diagnostic/)
})

test('grouped notification verification combines every assigned file and rejects mismatched fragments', t => {
  const {cwd,put} = fixture(t)
  const directory = 'tests/requirements/COL-005'
  const files = ['a-added', 'check-attention', 'check-runs', 'colleague-edits', 'finding-assignments', 'replies']
    .map(name => name + '.test.mjs')
  mkdirSync(join(cwd,directory))
  mkdirSync(join(cwd,'.next'))
  put('.next/BUILD_ID','notification-build')
  put('docs/requirements/README.md', '| ABC | [Test](one.md) |\n| COL | [Collaboration](collaboration.md) |')
  put('docs/requirements/collaboration.md', '<a id="col-005"></a>\n### COL-005 · M0 · draft · Notification checks\n\n**Acceptance.** Run every scenario.')
  for (const file of files) {
    put(directory + '/' + file, `import {test} from 'node:test'\ntest('COL-005 runs ${file}', () => {})`)
  }
  const env = {...process.env, CROSSCLAUSE_EXPECTED_BUILD_ID:'notification-build', GITHUB_RUN_ID:'12345', GITHUB_SHA:'a'.repeat(40)}
  function run(status, ...args) {
    const cycle = spawnSync(process.execPath, ['scripts/verify-cycle.mjs', ...args], {cwd,env,encoding:'utf8'})
    assert.equal(cycle.status, status, cycle.stdout + cycle.stderr)
  }
  const fragments = []
  for (const group of [1, 2, 3]) {
    run(0, '--group', String(group), '3', 'groups')
    const fragment = JSON.parse(readFileSync(join(cwd, `groups/group-${group}.json`), 'utf8'))
    const [notification] = fragment.observations
    assert.equal(notification.id, 'COL-005')
    assert.deepEqual(notification.files, [files[group - 1], files[group + 2]])
    assert.deepEqual(notification.counts, {pass:2, fail:0, skipped:0})
    fragments.push(fragment)
  }
  run(0, '--combine-groups', '3', 'groups')
  const report = () => JSON.parse(readFileSync(join(cwd,'.verification/latest.json'),'utf8'))
  const reportBeforeMismatch = report()
  const notification = reportBeforeMismatch.rows.find(row => row.id === 'COL-005')
  assert.deepEqual(notification.files, files)
  assert.deepEqual(notification.counts, {pass:6, fail:0, skipped:0})
  const partitionTimes = fragments.map(fragment => fragment.observations[0].durationMs)
  assert(partitionTimes.every(time => Number.isSafeInteger(time) && time > 0))
  assert.equal(notification.durationMs, partitionTimes.reduce((sum, time) => sum + time))
  put('groups/group-2.json', JSON.stringify({...fragments[1], observations: [fragments[0].observations[0]]}))
  run(2, '--combine-groups', '3', 'groups')
  assert.deepEqual(report(), reportBeforeMismatch)
  const failed = {...fragments[1].observations[0], counts: undefined, reason: 'ETIMEDOUT'}
  put('groups/group-2.json', JSON.stringify({...fragments[1], observations: [failed]}))
  run(1, '--combine-groups', '3', 'groups')
  assert.deepEqual(report().blocked, ['COL-005'])
})

test('every group count runs each suite file once and separates the longest suites', t => {
  const {cwd, put} = fixture(t)
  const ids = Array.from({length:8}, (_, index) => 'ABC-00' + (index + 1))
  put('docs/requirements/README.md', '| ABC | [Test](one.md) |\n| COL | [Collaboration](two.md) |\n| AST | [Assistant](three.md) |')
  const section = id => `<a id="${id.toLowerCase()}"></a>\n### ${id} · M0 · draft · Example\n\n**Acceptance.** Test\n`
  put('docs/requirements/one.md', ids.map(section).join('\n'))
  put('docs/requirements/two.md', section('COL-005'))
  const assistantSuites = [['AST-001', 9], ['AST-005', 12], ['AST-006', 4]].map(([id, count]) => [
    id, Array.from({length:count}, (_, index) => String(index).padStart(2, '0') + '.test.mjs')
  ])
  put('docs/requirements/three.md', assistantSuites.map(([id]) => section(id)).join('\n'))
  const expected = []
  // The last requirement has no suite.
  for (const [id, files] of [...ids.slice(0, -1).map(id => [id, ['unit.test.mjs']]),
    ...assistantSuites,
    ['COL-005', ['a.test.mjs', 'b.test.mjs', 'c.test.mjs']]]) {
    mkdirSync(join(cwd, 'tests/requirements', id), {recursive:true})
    for (const file of files) {
      put(`tests/requirements/${id}/${file}`, `import {test} from 'node:test'\ntest('${id} passes', () => {})`)
      expected.push(id + '/' + file)
    }
  }
  mkdirSync(join(cwd, '.next'))
  put('.next/BUILD_ID', 'balanced-build')
  put('scripts/suite-seconds.json', JSON.stringify({firstGroupSeconds:10, unmeasuredSeconds:5, runsAfter:{'ABC-003':'ABC-004'},
    seconds:{'ABC-001':90, 'ABC-002':80, 'COL-005':6}}))
  const env = {...process.env, CROSSCLAUSE_EXPECTED_BUILD_ID:'balanced-build', GITHUB_RUN_ID:'12345', GITHUB_SHA:'a'.repeat(40)}
  const run = (...args) => {
    const cycle = spawnSync(process.execPath, ['scripts/verify-cycle.mjs', ...args], {cwd, env, encoding:'utf8'})
    assert.equal(cycle.status, 0, cycle.stdout + cycle.stderr)
  }
  for (const total of [2, 3, 8]) {
    const directory = 'groups-' + total
    const groups = Array.from({length:total}, (_, index) => {
      run('--group', String(index + 1), String(total), directory)
      return JSON.parse(readFileSync(join(cwd, directory, `group-${index + 1}.json`), 'utf8')).observations
    })
    assert.deepEqual(groups.flat().flatMap(({id, files}) => files.map(file => id + '/' + file)).sort(), expected.toSorted())
    for (const [index, group] of groups.entries()) {
      for (const [id, files] of assistantSuites) {
        const assigned = files.filter((_, position) => position % total === index)
        const observed = group.filter(item => item.id === id).map(item => item.files)
        assert.deepEqual(observed, assigned.length ? [assigned] : [], `${id} in group ${index + 1} of ${total}`)
      }
    }
    assert(!groups.some(group => ['ABC-001', 'ABC-002'].every(id => group.some(row => row.id === id))))
    const together = groups.map(group => group.map(row => row.id)).find(group => group.includes('ABC-003'))
    assert.equal(together.indexOf('ABC-003'), together.indexOf('ABC-004') + 1)
    assert(together.includes('ABC-004'))
    run('--combine-groups', String(total), directory)
    const report = JSON.parse(readFileSync(join(cwd,'.verification/latest.json'),'utf8'))
    for (const [id, files] of assistantSuites) {
      assert.equal(report.rows.find(row => row.id === id).counts.pass, files.length)
    }
  }
})

test('invalid inputs never replace the latest valid report',t=>{
  const {run,put,cwd,spec}=fixture(t)
  run()
  spec('verified')
  run(2)
  spec()
  run(2,'--gate','unknown')
  put('.verification/cycle.lock','busy')
  run(2)
  assert.equal(readdirSync(join(cwd,'.verification/history')).length,1)
})

test('PNG links accept existing screenshots and reject missing files and fragments',t=>{
  const {cwd,put,run}=fixture(t)
  mkdirSync(join(cwd,'docs/assets'))
  put('README.md','![Editor](docs/assets/editor.png)')
  run(2)
  put('docs/assets/editor.png','')
  run()
  put('README.md','![Editor](docs/assets/editor.png#missing)')
  run(2)
})

test('roadmap catches missing, duplicate and wrong-stage assignments',t=>{
  const {run,put}=fixture(t)
  const entry='| A · Example | None | ABC-001 | Proof |'
  put('docs/roadmap.md',entry)
  run()
  for (const invalid of ['',entry+'\n'+entry,entry.replace('A ·','G ·')]) {
    put('docs/roadmap.md',invalid)
    run(2)
  }
})

test('verified never survives a missing or skipped suite',t=>{
  const {run,put,suite,spec}=fixture(t)
  const row=run()
  put('tests/requirements/ABC-001/spec.sha256',row.digest)
  suite("test('ABC-001 works',()=>{})")
  spec('verified')
  assert.equal(run().confirmed,true)
  suite("test.skip('ABC-001 deferred',()=>{})")
  assert.equal(run(1).confirmed,false)
  assert.equal(run(1).state,'incomplete')
  spec('implemented')
  put('docs/requirements/one.md','<a id="abc-002"></a>\n### ABC-002 · M0 · draft · Different\n\n**Acceptance.** Test')
  run(2)
})

test('roadmap and badge follow evidence through sign-off and regression',t=>{
  const {cwd,put,suite,spec,run}=fixture(t)
  const markers='<!-- progress:start -->\n<!-- progress:end -->'
  put('README.md',markers)
  put('ROADMAP.md','[Plan](docs/roadmap.md)\n'+markers)
  put('docs/roadmap.md','| A · Example | None | ABC-001 | Proof |')
  const snapshot = name => readFileSync(join(cwd,name+'.md'),'utf8')
  put('tests/requirements/ABC-001/spec.sha256',run().digest)
  suite("test('ABC-001 works',()=>{})")
  run()
  assert.match(snapshot('ROADMAP'),/- \[ \] \[ABC-001\]/)
  spec('verified')
  run()
  assert.match(snapshot('README'),/verified-1%20of%201-/)
  const signed=snapshot('ROADMAP')
  assert.match(signed,/- \[x\] \[ABC-001\]/)
  run()
  assert.equal(snapshot('ROADMAP'),signed)
  suite("test('ABC-001 fails',()=>{throw Error('private data')})")
  run(1)
  assert.match(snapshot('ROADMAP'),/- \[ \] \[ABC-001\]/)
  assert.doesNotMatch(snapshot('ROADMAP'),/private data/)
  assert.match(snapshot('README'),/verified-0%20of%201-/)
})

test('parallel verification requires the production build and publishes every outcome',t=>{
  const {cwd,put,suite}=fixture(t)
  const specification=readFileSync(join(cwd,'docs/requirements/one.md'),'utf8')
  put('docs/requirements/one.md',specification+'\n<a id="abc-002"></a>\n### ABC-002 · M0 · draft · Another\n\n**Acceptance.** Another check\n')
  mkdirSync(join(cwd,'tests/requirements/ABC-002'))
  suite(`import {existsSync} from 'node:fs'
    test('ABC-001 overlaps the second suite',async()=>{
      for(let attempt=0;attempt<80&&!existsSync('running-second');attempt++) {
        await new Promise(resolve=>setTimeout(resolve,25))
      }
      if(!existsSync('running-second')) throw Error('the second suite did not run concurrently')
    })
  `)
  put('tests/requirements/ABC-002/unit.test.mjs',`import {test} from 'node:test'
    import {writeFileSync} from 'node:fs'
    test('ABC-002 reports its own failure',()=>{
      writeFileSync('running-second','')
      throw Error('independent failure')
    })
  `)
  const run = (expected, options) => {
    const result = spawnSync(process.execPath,['scripts/verify-cycle.mjs'],
      {cwd,encoding:'utf8',env:{...process.env,...options}})
    assert.equal(result.status,expected,result.stdout+result.stderr)
  }
  const parallel = {CROSSCLAUSE_VERIFY_WORKERS:'2',CROSSCLAUSE_EXPECTED_BUILD_ID:'fixture-build'}
  run(2,parallel)
  mkdirSync(join(cwd,'.next'))
  put('.next/BUILD_ID','fixture-build')
  run(2,{...parallel,CROSSCLAUSE_VERIFY_WORKERS:'5'})
  run(1,parallel)
  const {rows, blocked}=JSON.parse(readFileSync(join(cwd,'.verification/latest.json'),'utf8'))
  assert.deepEqual(rows.map(({id,state})=>[id,state]),[['ABC-001','partial'],['ABC-002','failed']])
  assert.deepEqual(blocked,['ABC-002'])
})

test('parallel local verification serialises Compose suites even after a failure', t => {
  const {cwd,put} = fixture(t)
  const ids = ['OPS-001','OPS-005','OPS-007','OPS-008']
  put('docs/requirements/README.md','| ABC | [Test](one.md) |\n| OPS | [Operations](two.md) |')
  put('docs/requirements/two.md',ids.map(id =>
    `<a id="${id.toLowerCase()}"></a>\n### ${id} · M0 · draft · Example\n\n**Acceptance.** Test\n`).join('\n'))
  for (const id of ids) {
    mkdirSync(join(cwd,'tests/requirements',id))
    put(`tests/requirements/${id}/unit.test.mjs`,`import {test} from 'node:test'
      import {appendFileSync, existsSync, writeFileSync} from 'node:fs'
      import {setTimeout as wait} from 'node:timers/promises'
      test('${id} runs',async()=>{
        const id = '${id}'
        if (id === 'OPS-008') {
          for (let i=0;i<100&&!existsSync('order');i++) await wait(25)
          if (!existsSync('order')) throw Error('Compose did not start concurrently')
          return writeFileSync('independent','')
        }
        appendFileSync('order',id+' ')
        if (id === 'OPS-001') {
          for (let i=0;i<100&&!existsSync('independent');i++) await wait(25)
          if (existsSync('independent')) appendFileSync('order','overlap ')
          throw Error('fixture failure')
        }
      })`)
  }
  mkdirSync(join(cwd,'.next'))
  put('.next/BUILD_ID','fixture-build')
  const result = spawnSync(process.execPath,['scripts/verify-cycle.mjs'],{cwd,encoding:'utf8',
    env:{...process.env,CROSSCLAUSE_VERIFY_WORKERS:'3',CROSSCLAUSE_EXPECTED_BUILD_ID:'fixture-build'}})
  assert.equal(result.status,1,result.stdout+result.stderr)
  assert.equal(readFileSync(join(cwd,'order'),'utf8'),'OPS-001 overlap OPS-005 OPS-007 ')
  const {rows,blocked} = JSON.parse(readFileSync(join(cwd,'.verification/latest.json'),'utf8'))
  assert.deepEqual(blocked,['OPS-001'])
  assert.deepEqual(rows.filter(row=>ids.includes(row.id)).map(row=>row.counts.pass),[0,1,1,1])
})

test('a local cycle builds once, verifies the bundle and preserves evidence after a failed build',
  {skip: process.platform === 'win32'}, t => {
  const {cwd, put, suite} = fixture(t)
  const fakeBin = join(cwd,'bin')
  mkdirSync(fakeBin)
  put('package.json','{}')
  const builder = [
    '#!/usr/bin/env node',
    "const {appendFileSync, mkdirSync, writeFileSync} = require('node:fs')",
    "appendFileSync('builds',process.argv.slice(2).join(' ')+'\\n')",
    "if (process.env.CROSSCLAUSE_TEST_BUILD_FAIL === '1') process.exit(1)",
    "mkdirSync('.next',{recursive:true})",
    "writeFileSync('.next/BUILD_ID','local-build')",
  ].join('\n')
  writeFileSync(join(fakeBin,'pnpm'),builder,{mode:0o755})
  suite([
    "import assert from 'node:assert/strict'",
    "import {appendFileSync} from 'node:fs'",
    "test('ABC-001 receives the exact build ID',()=>{",
    "  assert.equal(process.env.CROSSCLAUSE_EXPECTED_BUILD_ID,'local-build')",
    "  appendFileSync('runs','suite\\n')",
    "})",
  ].join('\n'))

  const run = (expected, overrides = {}) => {
    const result = spawnSync(process.execPath,['scripts/verify-cycle.mjs'],{cwd,encoding:'utf8',env:{
      ...process.env, PATH:fakeBin+':'+process.env.PATH, CROSSCLAUSE_VERIFY_WORKERS:'2',
      CROSSCLAUSE_EXPECTED_BUILD_ID:'', CROSSCLAUSE_BROWSER_BUILD_WEBPACK:'1',
      CROSSCLAUSE_TEST_BUILD_FAIL:'0', ...overrides,
    }})
    assert.equal(result.status,expected,result.stdout+result.stderr)
    return result
  }

  run(0)
  assert.equal(readFileSync(join(cwd,'builds'),'utf8'),'build --webpack\n')
  run(0,{CROSSCLAUSE_EXPECTED_BUILD_ID:'local-build'})
  assert.equal(readFileSync(join(cwd,'builds'),'utf8'),'build --webpack\n')
  const latest = join(cwd,'.verification/latest.json')
  const previous = readFileSync(latest,'utf8')
  assert.match(run(2,{CROSSCLAUSE_EXPECTED_BUILD_ID:'foreign-build',CROSSCLAUSE_VERIFY_WORKERS:'1'}).stderr,
    /requires a matching production build ID/)
  assert.match(run(2,{CROSSCLAUSE_TEST_BUILD_FAIL:'1'}).stderr,/production build failed before the requirement suites ran/)
  assert.equal(readFileSync(join(cwd,'runs'),'utf8'),'suite\nsuite\n')
  assert.equal(readFileSync(latest,'utf8'),previous)
  assert.equal(existsSync(join(cwd,'.verification/cycle.lock')),false)
})

test('isolated verification groups combine one exact observation per requirement', t => {
  const {cwd, put, suite} = fixture(t)
  put('docs/requirements/one.md', '<a id="abc-001"></a>\n### ABC-001 · M0 · draft · First\n\n**Acceptance.** Test\n\n' +
    '<a id="abc-002"></a>\n### ABC-002 · M0 · draft · Second\n\n**Acceptance.** Test\n')
  mkdirSync(join(cwd, 'tests/requirements/ABC-002'))
  mkdirSync(join(cwd, '.next'))
  put('.next/BUILD_ID', 'exact-build')
  put('scripts/suite-seconds.json', JSON.stringify({firstGroupSeconds:0, unmeasuredSeconds:1, seconds:{}}))
  suite("test('ABC-001 passes', () => {})")
  put('tests/requirements/ABC-002/unit.test.mjs', "import { test } from 'node:test'\ntest('ABC-002 fails', () => { throw Error('failed check') })\n")
  const identity = {GITHUB_RUN_ID:'12345', GITHUB_SHA:'a'.repeat(40), CROSSCLAUSE_EXPECTED_BUILD_ID:'exact-build'}
  const run = (expected, args, overrides = {}) => {
    const result = spawnSync(process.execPath, ['scripts/verify-cycle.mjs', ...args], {cwd, encoding:'utf8', env:{...process.env, ...identity, ...overrides}})
    assert.equal(result.status, expected, result.stdout + result.stderr)
  }
  run(2, ['--group', '1', '2', 'groups'], {CROSSCLAUSE_EXPECTED_BUILD_ID:'unrelated-build'})
  run(0, ['--group', '1', '2', 'groups'])
  run(2, ['--combine-groups', '2', 'groups'])
  run(1, ['--group', '2', '2', 'groups'])
  run(2, ['--combine-groups', '2', 'groups'], {GITHUB_RUN_ID:'54321'})
  run(2, ['--combine-groups', '2', 'groups'], {GITHUB_SHA:'b'.repeat(40)})
  run(1, ['--combine-groups', '2', 'groups'])
  const reportPath = join(cwd, '.verification/latest.json')
  const published = readFileSync(reportPath, 'utf8')
  const report = JSON.parse(published)
  assert.deepEqual(report.rows.map(({id, state}) => [id, state]), [['ABC-001', 'partial'], ['ABC-002', 'failed']])
  assert.deepEqual(report.blocked, ['ABC-002'])
  assert.deepEqual(report.source, {workflowRun:'12345', commit:'a'.repeat(40)})

  const first = JSON.parse(readFileSync(join(cwd, 'groups/group-1.json'), 'utf8'))
  const secondPath = 'groups/group-2.json'
  const second = JSON.parse(readFileSync(join(cwd, secondPath), 'utf8'))
  for (const invalid of [
    {...second, observations:first.observations},
    {...second, observations:[{...second.observations[0], files:[]}]},
    {...second, observations:[{...second.observations[0], digest:'different'}]},
    {...second, observations:[{...second.observations[0], durationMs:-1}]},
    {...second, observations:[{...second.observations[0], durationMs:undefined}]},
  ]) {
    put(secondPath, JSON.stringify(invalid))
    run(2, ['--combine-groups', '2', 'groups'])
    assert.equal(readFileSync(reportPath, 'utf8'), published)
  }
})

test('an interrupted cycle terminates its suite and keeps the previous report', {
  timeout: 12000,
  skip: process.platform === 'win32',
}, async t => {
  const {cwd,run,suite}=fixture(t)
  run()
  const report=join(cwd,'.verification/latest.json')
  const original=readFileSync(report,'utf8')
  suite([
    "import { writeFileSync } from 'node:fs'",
    "test('ABC-001 pending', async () => {",
    "  writeFileSync('suite-ready', 'ready')",
    "  await new Promise(resolve => setTimeout(resolve, 30000))",
    "})",
  ].join('\n'))
  const cycle=spawn(process.execPath,['scripts/verify-cycle.mjs'],{cwd,stdio:'ignore'})
  const closed=once(cycle,'close')
  try {
    for(let attempt=0; attempt<100 && !existsSync(join(cwd,'suite-ready')); attempt++) await wait(50)
    assert(existsSync(join(cwd,'suite-ready')))
    cycle.kill('SIGTERM')
    assert.deepEqual(await closed,[143,null])
    assert.equal(readFileSync(report,'utf8'),original)
    assert.equal(readdirSync(join(cwd,'.verification/history')).length,1)
    assert.equal(existsSync(join(cwd,'.verification/cycle.lock')),false)
  } finally {
    if(cycle.exitCode===null && cycle.signalCode===null) {
      cycle.kill('SIGTERM')
      await closed
    }
  }
})

test('cancelling during the local build stops its child and retains the previous report', {
  timeout: 12000,
  skip: process.platform === 'win32',
}, async t => {
  const {cwd,put,run}=fixture(t)
  run()
  const report=join(cwd,'.verification/latest.json')
  const original=readFileSync(report,'utf8')
  const fakeBin=join(cwd,'bin')
  mkdirSync(fakeBin)
  put('package.json','{}')
  const worker=[
    "const {writeFileSync}=require('node:fs')",
    "process.on('SIGTERM',()=>{writeFileSync('build-stopped','stopped');process.exit()})",
    "writeFileSync('build-ready','ready')",
    'setInterval(()=>{},1000)',
  ].join('\n')
  const builder=[
    '#!/usr/bin/env node',
    "const {spawn}=require('node:child_process')",
    'spawn(process.execPath,["-e",'+JSON.stringify(worker)+'],{stdio:"ignore"})',
    'setInterval(()=>{},1000)',
  ].join('\n')
  writeFileSync(join(fakeBin,'pnpm'),builder,{mode:0o755})
  const cycle=spawn(process.execPath,['scripts/verify-cycle.mjs'],{cwd,stdio:'ignore',env:{
    ...process.env, PATH:fakeBin+':'+process.env.PATH, CROSSCLAUSE_VERIFY_WORKERS:'1', CROSSCLAUSE_EXPECTED_BUILD_ID:'',
  }})
  const closed=once(cycle,'close')
  try {
    for(let attempt=0;attempt<100&&!existsSync(join(cwd,'build-ready'));attempt++) await wait(50)
    assert(existsSync(join(cwd,'build-ready')))
    cycle.kill('SIGTERM')
    assert.deepEqual(await closed,[143,null])
    assert.equal(readFileSync(join(cwd,'build-stopped'),'utf8'),'stopped')
    assert.equal(readFileSync(report,'utf8'),original)
    assert.equal(readdirSync(join(cwd,'.verification/history')).length,1)
    assert.equal(existsSync(join(cwd,'.verification/cycle.lock')),false)
  } finally {
    if(cycle.exitCode===null && cycle.signalCode===null) {
      cycle.kill('SIGTERM')
      await closed
    }
  }
})
