// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const policy = read(new URL('../license-policy.json', import.meta.url))
const exceptions = read(new URL('../license-exceptions.json', import.meta.url))
const present = value => typeof value === 'string' && value.trim().length > 0

export function hasProject(files) {
  const manifests = files.filter(path => /(^|\/)(package\.json|pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$/.test(path))
  if (!manifests.length) return false
  assert.deepEqual(manifests.sort(), ['package.json', 'pnpm-lock.yaml'],
    'Licence review requires one root package.json and pnpm-lock.yaml')
  return true
}

export function inspect(report, approvals = exceptions, today = new Date().toISOString().slice(0, 10)) {
  assert(report && typeof report === 'object' && !Array.isArray(report), 'Invalid pnpm report')
  assert(Array.isArray(approvals))
  for (const item of approvals) {
    assert([item.name, item.version, item.license, item.reason, item.review, item.expires].every(present))
    assert(new URL(item.review).protocol === 'https:', 'Expected HTTPS review link')
    assert(new Date(item.expires).toISOString().slice(0, 10) === item.expires && item.expires > today,
      'Invalid or expired licence exception for ' + item.name)
  }
  const results = []
  for (const [license, packages] of Object.entries(report)) {
    assert(present(license) && Array.isArray(packages) && packages.length, 'Invalid licence group')
    for (const pkg of packages) {
      assert(present(pkg.name) && Array.isArray(pkg.versions) && pkg.versions.length, 'Invalid package')
      for (const version of pkg.versions) {
        assert(present(version))
        const blocked = policy.block.some(id => id.toLowerCase() === license.toLowerCase())
        const approved = approvals.some(a => a.name === pkg.name && a.version === version && a.license === license)
        const status = blocked ? 'blocked' : policy.allow.includes(license) ? 'allowed' : approved ? 'exception' : 'review'
        results.push({ name: pkg.name, version, license, status })
      }
    }
  }
  return results
}

function summary(message) {
  console.log(message)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n')
}

if (import.meta.main) {
  const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  // Some npm distributions provide a shell launcher without a shebang.
  const pnpm = (...args) => run('/bin/sh', '-c', 'pnpm "$@"', 'pnpm', ...args)
  inspect({})
  if (!hasProject(run('git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))) {
    summary('No Node manifest or lockfile found. No packages scanned.')
  } else {
    const manifest = read('package.json')
    pnpm('install', '--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile')
    const report = pnpm('licenses', 'list', '--recursive', '--include-workspace-root', '--json')
    const rows = inspect(JSON.parse(report))
    const declared = ['dependencies', 'devDependencies', 'optionalDependencies'].some(k => Object.keys(manifest[k] ?? {}).length)
    assert(rows.length || !declared, 'Empty licence report for declared dependencies')
    const failures = rows.filter(r => ['blocked', 'review'].includes(r.status))
    for (const row of rows) if (row.status !== 'allowed') console.log(JSON.stringify(row))
    summary('Checked ' + rows.length + ' package versions. Unresolved licences: ' + failures.length + '. See job log for details.')
    if (failures.length) process.exitCode = 1
  }
}
