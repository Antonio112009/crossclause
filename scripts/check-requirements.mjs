// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8').replaceAll('\r\n','\n')
const prose = value => value.replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, '')
const files = [...readdirSync(root).filter(p => p.endsWith('.md')),
  ...readdirSync(join(root, 'docs'), {recursive:true}).filter(p => p.endsWith('.md')).map(p => join('docs',p))]
const docs = new Map(files.map(p => [p,read(p)]))
export const requirements = []
const errors = []
const ids = new Set()
const catalog = docs.get('docs/requirements/README.md')
const groups = new Map()
for (const [,prefix,file] of catalog.matchAll(/^\| ([A-Z]+) \| \[.*?\]\(([^)]+)\)/gm)) {
  if (groups.has(file) || [...groups.values()].includes(prefix)) errors.push('Duplicate group '+prefix)
  groups.set(file,prefix)
}
if (!groups.size) errors.push('Empty catalog')
const counts = {M0:0,M1:0,M2:0}
for (const [path,raw] of docs) {
  // Derived links are rebuilt from the current catalogue, even after a file moves.
  const body = prose(raw).replace(/<!-- progress:start -->[\s\S]*?<!-- progress:end -->/g,'')
  const anchors = [...body.matchAll(/<a id="([^"]+)"><\/a>/g)].map(m=>m[1])
  if (anchors.length !== new Set(anchors).size) errors.push(path+' duplicate anchor')
  for (const [,link] of body.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:/.test(link)) continue
    const [file,id] = link.split('#')
    if (/^\.\.\/\.\.\/tests\/requirements\/[A-Z]+-\d{3}\/[\w.-]+$/.test(file)) {
      try { readFileSync(resolve(root,path,'..',file)) } catch { errors.push(path+' missing evidence '+link) }
      continue
    }
    const target = file ? relative(root,resolve(root,path,'..',file)) : path
    if (target === 'LICENSE' && !id && existsSync(join(root,target))) continue
    if (/^docs\/assets\/[a-z0-9-]+\.(?:svg|png)$/.test(target) && !id && existsSync(join(root,target))) continue
    if (!docs.has(target) || (id && !docs.get(target).includes('<a id="'+id+'"></a>')))
      errors.push(path+' broken link '+link)
  }
  if (!path.startsWith('docs/requirements/') || path.endsWith('/README.md')) continue
  const prefix = groups.get(path.slice('docs/requirements/'.length))
  const sections = raw.split(/^### (?=[A-Z]+-\d{3} · )/m).slice(1).map(s => s.replace(/\n<a id="[^"]+"><\/a>\s*$/, '').trim())
  if (!prefix || !sections.length || sections.length !== anchors.length) errors.push(path+' check catalog and sections')
  for (const [i,section] of sections.entries()) {
    const match = /^([A-Z]+-\d{3}) · (M[012]) · (draft|ready|implemented|verified|retired) · .+$/m.exec(section.split('\n')[0])
    if (!match) { errors.push(path+' invalid heading '+section.split('\n')[0]); continue }
    const [,id,stage,status] = match
    if (ids.has(id) || !id.startsWith(prefix+'-') || anchors[i] !== id.toLowerCase()) errors.push(path+' invalid ID '+id)
    const title = match[0].split(' · ').slice(3).join(' · ')
    const content = section.slice(section.indexOf('\n')).replace(/^\*\*Evidence\.\*\* .*$/gm,'').trim()
    requirements.push({id, stage, status, title, path, text: title+'\n'+content})
    ids.add(id)
    counts[stage]++
    if (!/^\*\*Acceptance\.\*\* \S/m.test(section)) errors.push(id+' missing acceptance')
    if (status==='verified' && !section.split('\n').some(line=>line.startsWith('**Evidence.** ') &&
      line.includes('](../../tests/requirements/'+id+'/') && line.includes('.test.mjs)'))) errors.push(id+' missing suite link')
    if (status==='retired' && !/\]\([^)]+\)/.test(section)) errors.push(id+' missing reference')
  }
}
for (const [file,prefix] of groups) {
  if (!requirements.some(r=>r.path==='docs/requirements/'+file && r.id.startsWith(prefix+'-'))) errors.push('Empty group '+prefix)
}
const plan = docs.get('docs/roadmap.md')
if (plan !== undefined) {
  const assignments = new Map()
  for (const match of plan.matchAll(/^\| ([A-R]) · [^|]+\|[^|]+\|([^|]+)\|/gm)) {
    const [,work,items] = match
    const label = match[0].split('|')[1].trim()
    const stage = work <= 'F' ? 'M0' : work <= 'N' ? 'M1' : 'M2'
    for (const item of items.trim().split(/,\s*/)) {
      const range = /^([A-Z]+)-(\d{3})(?:–(\d{3}))?$/.exec(item)
      if (!range) { errors.push('Invalid roadmap range '+item); continue }
      const [,prefix,first,last=first] = range
      if (first>last) errors.push('Reversed range '+item)
      for (let n=Number(first); n<=Number(last); n++) {
        const id=prefix+'-'+String(n).padStart(3,'0')
        if (assignments.has(id) || !ids.has(id)) errors.push('Duplicate or unknown roadmap ID '+id)
        assignments.set(id,{stage,label})
      }
    }
  }
  for(const entry of requirements) {
    entry.workPackage = assignments.get(entry.id)?.label
    if(entry.status!=='retired' && assignments.get(entry.id)?.stage!==entry.stage)
      errors.push('Missing or incorrect roadmap milestone '+entry.id)
  }
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else console.log(files.length+' documents, '+ids.size+' requirements, local links OK', counts)
