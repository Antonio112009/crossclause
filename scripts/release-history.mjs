// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'

const version = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(alpha|beta|rc)\.(?:0|[1-9]\d*))?$/

export function imageTags(tag, sha) {
  assert(/^[a-f0-9]{40}$/.test(sha), 'Invalid release SHA')
  if (tag === 'edge') return ['edge']
  const match = version.exec(tag)
  assert(match, 'Expected a Crossclause release tag')
  const [, major, minor, channel] = match
  const aliases = channel ? [channel] : major === '0' ? ['preview'] : [major+'.'+minor, major, 'latest']
  return [tag.slice(1), 'sha-'+sha, ...aliases]
}

export function record(history, tag, markdown) {
  assert(version.test(tag))
  const seen = new Set()
  for (const [, tick, id, status, state] of markdown.matchAll(/^- \[([ x])\] \[([A-Z]+-\d{3})\].* · `([a-z]+)` · `([a-z]+)`$/gm)) {
    assert(!seen.has(id), 'Duplicate '+id)
    seen.add(id)
    const confirmed = tick === 'x'
    assert.equal(confirmed, status === 'verified' && state === 'passed', 'Invalid evidence for '+id)
    const introduced = history.get(id)?.introduced ?? (confirmed ? tag : null)
    history.set(id, { introduced, confirmed })
  }
  const totals = markdown.match(/\*\*(\d+) of (\d+) requirements verified\.\*\*/)
  assert(totals && seen.size > 0 && Number(totals[2]) === seen.size, 'Incomplete roadmap for '+tag)
  for (const [id, row] of history) if (!seen.has(id)) row.confirmed = false
  assert.equal([...history.values()].filter(r => r.confirmed).length, Number(totals[1]))
}

export function releaseHistory(tag) {
  assert(version.test(tag), 'Invalid release tag')
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  assert.equal(git('rev-parse', '--is-shallow-repository'), 'false', 'Fetch full history and tags')
  const ref = 'refs/tags/'+tag
  const sha = git('rev-parse', ref+'^{commit}')
  const tags = new Map()
  for (const name of git('tag', '--merged', ref, '--list', 'v*').split('\n').filter(t => version.test(t))) {
    const commit = git('rev-parse', 'refs/tags/'+name+'^{commit}')
    assert(!tags.has(commit), 'Ambiguous release tags on '+commit)
    tags.set(commit, name)
  }
  const history = new Map()
  for (const commit of git('rev-list', '--first-parent', '--reverse', sha).split('\n')) {
    if (tags.has(commit)) record(history, tags.get(commit), git('show', commit+':ROADMAP.md'))
  }
  return { tag, sha, requirements: Object.fromEntries(history) }
}

if (import.meta.main) {
  const [tag, mode] = process.argv.slice(2)
  if (mode === '--image-tags') console.log(imageTags(tag, process.env.IMAGE_SHA).join('\n'))
  else console.log(JSON.stringify(releaseHistory(tag), null, 2))
}
