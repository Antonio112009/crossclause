// SPDX-License-Identifier: AGPL-3.0-only
import { basename } from 'node:path'
import { run } from 'node:test'
import report from './test-results.mjs'

const [, , slots, ...files] = process.argv
const longerFirst = ['replies.test.mjs', 'check-runs.test.mjs', 'finding-assignments.test.mjs',
  'review-requests.test.mjs', 'colleague-edits.test.mjs', 'check-attention.test.mjs']
const ordered = longerFirst.flatMap(name => files.filter(file => basename(file) === name))
ordered.push(...files.filter(file => !longerFirst.includes(basename(file))))

// The test CLI sorts explicit file arguments, so use the runner's ordered file input.
const events = run({files:ordered, concurrency:Number(slots), isolation:'process'})
events.on('test:summary', summary => {
  if (!summary.file && !summary.success) process.exitCode = 1
})
for await (const result of report(events)) process.stdout.write(result)
