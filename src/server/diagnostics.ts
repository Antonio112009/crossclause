// SPDX-License-Identifier: AGPL-3.0-only
import { ConfigurationError } from "./config.ts"

export type FailureArea = "authentication" | "database" | "integrity-check" | "pdf-renderer" | "readiness" | "request"

const repeatInterval = 60_000
const maxRememberedFailures = 500
const reported = new WeakSet<object>()
const lastReport = new Map<string, number>()

// Schema object names are safe to record. PostgreSQL's message, detail and context can quote saved values.
const databaseNames = ["schema", "table", "column", "constraint"] as const

function identifier(value: unknown) {
  return typeof value === "string" && /^[A-Za-z_]\w{0,62}$/.test(value) ? value : undefined
}

function missingObject(error: Record<string, unknown> | undefined) {
  // These schema errors carry the object's name only in the message. Accept nothing but a plain identifier.
  const pattern = {
    "42P01": /^relation "([A-Za-z_][\w.]*)" does not exist$/,
    "42703": /^column "?([A-Za-z_][\w.]*)"? does not exist$/,
    "42501": /^permission denied for (?:table|schema|function|sequence|view) ([A-Za-z_]\w*)$/,
  }[String(error?.code)]
  return pattern?.exec(String(error?.message))?.[1]
}

function codeLocation(error: Error) {
  // V8 puts the message before the frames, and a message can itself contain text that looks like a frame.
  const message = String(error.message)
  const start = error.stack?.indexOf(message) ?? -1
  if (!error.stack || start < 0) return []
  const frames: string[] = []
  for (const line of error.stack.slice(start + message.length).split("\n").slice(1)) {
    const frame = /^\s+at (?:(?:async )?([\w$.<>]+) (?:\[as [\w$.]+\] )?\()?(?:async )?(?:file:\/\/)?([^()\s]+:\d+:\d+)\)?$/.exec(line)
    if (!frame || /^node:|\/node_modules\//.test(frame[2])) continue
    const path = frame[2].replace(process.cwd() + "/", "")
    frames.push(frame[1] ? `${frame[1]} ${path}` : path)
    if (frames.length === 3) break
  }
  return frames
}

/** Writes a content-free record of an unexpected failure. Never pass the message or request values to the log. */
export function reportFailure(area: FailureArea, failure: unknown) {
  try {
    const error = failure instanceof Error ? failure : undefined
    if (error) {
      // An outer handler may see an error that the database layer has already recorded.
      if (reported.has(error)) return
      reported.add(error)
      // Next.js signals redirects, missing pages and dynamic rendering by throwing.
      if ("digest" in error && /^(?:NEXT_|DYNAMIC_|BAILOUT_)/.test(String(error.digest))) return
      if (error.name === "AbortError" && !(error.cause instanceof Error && error.cause.name === "TimeoutError")) return
    }
    const details = error as (Error & Record<string, unknown>) | undefined
    const record: Record<string, unknown> = {
      event: "internal_failure",
      area,
      type: identifier(error?.constructor.name) ?? typeof failure,
      code: identifier(details?.code) ?? (/^[0-9A-Z]{5}$/.test(String(details?.code)) ? details?.code : undefined),
    }
    for (const name of databaseNames) record[name] = identifier(details?.[name])
    record.object = missingObject(details)
    // Configuration messages are fixed text which names the setting and never its value.
    if (error instanceof ConfigurationError) record.reason = error.message
    record.location = error ? codeLocation(error) : []

    const now = Date.now()
    const key = JSON.stringify(record)
    if (now - (lastReport.get(key) ?? -Infinity) < repeatInterval) return
    if (lastReport.size >= maxRememberedFailures) lastReport.clear()
    lastReport.set(key, now)
    console.error(JSON.stringify({ time: new Date(now).toISOString(), ...record }))
  } catch {
    // Diagnostics must never change the outcome of a request.
  }
}
