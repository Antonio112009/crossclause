// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const hour = 3_600_000
const iso = time => new Date(time).toISOString()
const usage = 'Expected start <1–24 hours> [--new], status [startedAt], checkpoint <ID> <phase> "<next action>", stop or history'

function validateCheckpoint({id, phase, next}) {
  assert(typeof id === 'string' && /^[A-Z]+-\d{3}$/.test(id) &&
    typeof phase === 'string' && /^[a-z][a-z-]{0,31}$/.test(phase), usage)
  assert(typeof next === 'string' && next.trim() && next.length <= 240 && !/\p{Cc}/u.test(next),
    'Give a single next action of up to 240 characters')
  assert(!/(?:bearer\s+|(?:token|secret|password|api[-_]?key)\s*[=:]|sk-[\w-]{12}|gh[pousr]_|github_pat_)/i.test(next),
    'Keep credentials out of checkpoints')
}

// Replaying the journal also prevents a malformed record from silently opening a fresh window.
function replay(events, now) {
  let current = { state:'missing' }
  let last = 0
  for (const event of events) {
    const time = Date.parse(event.timestamp)
    assert(time >= last && time <= now && iso(time) === event.timestamp, 'Invalid journal time or clock moved backwards')
    last = time
    if (event.type === 'start') {
      assert(current.state !== 'active' || event.timestamp >= current.deadline, 'Overlapping windows')
      assert(event.timestamp !== current.startedAt && Number.isInteger(event.hours) && event.hours >= 1 && event.hours <= 24, 'Invalid start')
      current = {state:'active', startedAt:event.timestamp, deadline:iso(time + event.hours * hour), checkpoint:null}
    } else if (event.type === 'expired') {
      assert(current.state === 'active' && event.timestamp === current.deadline, 'Invalid expiry')
      current.state = 'expired'
    } else {
      assert(current.state === 'active' && event.timestamp < current.deadline, 'Unexpected event outside a window')
      if (event.type === 'stop') current.state = 'stopped'
      else {
        assert(event.type === 'checkpoint' && typeof event.branch === 'string' && event.branch, 'Invalid checkpoint')
        validateCheckpoint(event)
        current.checkpoint = event
      }
    }
  }
  if (current.state === 'active' && iso(now) >= current.deadline) current.state = 'expired'
  return current
}

export function goalWindow(root, [command, ...args], clock = Date.now) {
  const [first, second, third] = args
  if (command === 'start') assert(/^(?:[1-9]|1\d|2[0-4])$/.test(first) && (args.length === 1 || (args.length === 2 && second === '--new')), usage)
  else if (command === 'checkpoint') assert(args.length === 3, usage)
  else if (command === 'status') assert(args.length <= 1, usage)
  else assert((command === 'history' || command === 'stop') && !args.length, usage)

  const dir = join(root, '.verification', 'goal-window')
  mkdirSync(dir, { recursive:true, mode:0o700 })
  const db = new DatabaseSync(join(dir,'journal.sqlite'), { timeout:5000 })
  try {
    // Serialise check and append across concurrent triggers. A crash rolls back the whole operation.
    db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, entry TEXT NOT NULL) STRICT')
    const events = db.prepare('SELECT entry FROM events ORDER BY seq').all().map(row => JSON.parse(row.entry))
    const now = clock()
    const current = replay(events, now)
    const active = current.state === 'active'
    let event
    if (command === 'start' && !active) {
      assert(current.state === 'missing' || second === '--new', 'Window closed. A newly authorised start requires --new')
      event = {hours:Number(first)}
    }
    if (command === 'stop' && active) event = {}
    if (command === 'checkpoint') {
      assert(active, 'No active window')
      event = {id:first, phase:second, next:third}
      validateCheckpoint(event)
      event.branch = execFileSync('git', ['branch','--show-current'], {cwd:root, encoding:'utf8'}).trim() || 'HEAD'
    }
    if (command === 'status' && args.length) assert(current.startedAt === first, 'Different development window')
    function append(entry) {
      db.prepare('INSERT INTO events (entry) VALUES (?)').run(JSON.stringify(entry))
      events.push(entry)
    }
    // Once a trigger observes expiry, rolling the local clock back cannot reopen this window.
    if (current.state === 'expired' && events.at(-1).type !== 'expired') append({type:'expired',timestamp:current.deadline})
    if (event) append({type:command, timestamp:iso(now), ...event})
    const result = event ? replay(events, now) : current
    db.exec('COMMIT')
    if (command === 'history') return events
    if (command === 'start') result.notice = 'This command only records a deadline. It does not schedule an agent.'
    return result
  } finally {
    db.close()
  }
}

if (import.meta.main) {
  try {
    const result = goalWindow(join(import.meta.dirname,'..'), process.argv.slice(2))
    console.log(JSON.stringify(result,null,2))
    if (process.argv[2] === 'status' && result.state !== 'active') process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
