// SPDX-License-Identifier: AGPL-3.0-only
// The test runner streams diagnostics too. Persist only aggregate counts.
export default async function* results(events) {
  const id = process.env.CROSSCLAUSE_REQUIREMENT_ID
  const counts = {pass:0, fail:0, skipped:0}
  for await (const {type,data} of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue
    if (data.skip || data.todo) counts.skipped++
    else if (type === 'test:fail') counts.fail++
    else if (data.details?.type !== 'suite') {
      if (data.name.startsWith(id+' ')) counts.pass++
      else counts.skipped++
    }
  }
  yield JSON.stringify(counts)
}
