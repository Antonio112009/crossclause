// SPDX-License-Identifier: AGPL-3.0-only
// The test runner streams diagnostics too. Persist only aggregate counts.
export default async function* results(events) {
  const prefix = process.env.CROSSCLAUSE_REQUIREMENT_ID + ' '
  const diagnostics = process.env.CROSSCLAUSE_REQUIREMENT_DIAGNOSTICS === '1'
  const counts = {pass:0, fail:0, skipped:0}
  for await (const {type,data} of events) {
    if (diagnostics && data.name?.startsWith(prefix)) {
      if (type === 'test:dequeue') process.stderr.write('Started ' + data.name + '\n')
      if (type === 'test:complete' && !data.skip && !data.todo) {
        const result = data.details.passed ? 'Passed ' : 'Failed '
        process.stderr.write(result + data.name + ' (' + Math.round(data.details.duration_ms) + ' ms)\n')
      }
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue
    if (data.skip || data.todo) counts.skipped++
    else if (type === 'test:fail') {
      counts.fail++
      if (diagnostics) {
        process.stderr.write(data.name + '\n' + (data.details?.error?.message ?? 'Test failed') + '\n')
      }
    }
    else if (data.details?.type !== 'suite') {
      if (data.name.startsWith(prefix)) counts.pass++
      else counts.skipped++
    }
  }
  yield JSON.stringify(counts)
}
