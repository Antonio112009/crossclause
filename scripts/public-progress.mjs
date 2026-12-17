// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const start = '<!-- progress:start -->'
const end = '<!-- progress:end -->'
const confirmed = rows => rows.filter(row => row.confirmed).length
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

function replaceSection(source, content) {
  const parts = source.split(start)
  const tail = source.split(end)
  if (parts.length !== 2 || tail.length !== 2 || source.indexOf(end) < source.indexOf(start)) {
    throw Error('Expected exactly one public progress section per document')
  }
  return parts[0]+start+'\n'+content+'\n'+end+tail[1]
}

export function publicProgress(rows) {
  const active = rows.filter(r=>r.state!=='retired')
  const done = confirmed(active)
  const colour = done === active.length && done > 0 ? '19704c' : '315d9d'
  const badge = '[![Verified requirements: '+done+' of '+active.length+'](https://img.shields.io/badge/verified-'+done+'%20of%20'+active.length+'-'+colour+')](ROADMAP.md#progress)'
  const packages = Map.groupBy(active, r=>r.workPackage)
  const lines = [
    '**'+done+' of '+active.length+' requirements verified.**',
    '', '| Milestone | Confirmed | Partial evidence | Other open |', '| --- | ---: | ---: | ---: |'
  ]
  for (const stage of ['M0','M1','M2']) {
    const group = active.filter(r=>r.stage===stage)
    const done = confirmed(group)
    const partial = group.filter(row => row.state === 'partial').length
    lines.push('| '+stage+' | '+done+' / '+group.length+' | '+partial+' | '+(group.length-done-partial)+' |')
  }
  for (const label of [...packages.keys()].sort()) {
    if (!label) throw Error('Missing work package for public checklist')
    const group = packages.get(label)
    const total = confirmed(group)
    lines.push('', '<details>', '<summary>'+group[0].stage+' · '+escape(label)+' — '+total+'/'+group.length+
      (total===group.length?' ✓':'')+'</summary>', '')
    for (const row of group) {
      lines.push('- ['+(row.confirmed?'x':' ')+'] ['+row.id+']('+row.path+'#'+row.id.toLowerCase()+') '+
        escape(row.title)+' · `'+row.status+'` · `'+row.state+'`')
    }
    lines.push('', '</details>')
  }
  const badgeRow = [
    '[![Verification](https://img.shields.io/github/actions/workflow/status/Antonio112009/crossclause/verify.yml?branch=main&label=checks&logo=githubactions&logoColor=white)](https://github.com/Antonio112009/crossclause/actions/workflows/verify.yml)',
    badge,
    '[![Licence: AGPL-3.0-only](https://img.shields.io/badge/licence-AGPL--3.0--only-183765)](LICENSE)',
    '[![Node.js 26](https://img.shields.io/badge/Node.js-26-367642?logo=nodedotjs&logoColor=white)](docs/verification.md)',
    '[![Last commit](https://img.shields.io/github/last-commit/Antonio112009/crossclause?color=315d9d)](https://github.com/Antonio112009/crossclause/commits/main/)'
  ].join(' ')
  return {badge:badgeRow, checklist:lines.join('\n')}
}

export function refreshProgress(root, rows) {
  if (!existsSync(join(root,'ROADMAP.md'))) return // Minimal tracker fixtures
  const {badge,checklist} = publicProgress(rows)
  const updates = [['README.md',badge],['ROADMAP.md',checklist]].map(([name,content])=>{
    const path = join(root,name)
    const original = readFileSync(path,'utf8')
    return {path,original,updated:replaceSection(original,content)}
  })
  for (const {path,original,updated} of updates) {
    if (original===updated) continue
    writeFileSync(path+'.tmp',updated,{flag:'wx'})
    renameSync(path+'.tmp',path)
  }
}
