// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac } from "node:crypto"
import { readSession, type AuthRuntime } from "./auth.ts"
import { validUuid } from "./organisations.ts"

function submittedEmail(body: string) {
  try {
    const email: unknown = JSON.parse(body)?.email
    return typeof email === "string" ? email.trim().toLowerCase() : undefined
  } catch {
    return undefined
  }
}

function cookieValue(headers: Headers, name: string) {
  for (const pair of headers.get("cookie")?.split(";") ?? []) {
    const separator = pair.indexOf("=")
    if (separator < 0 || pair.slice(0, separator).trim() !== name) continue
    try {
      return decodeURIComponent(pair.slice(separator + 1).trim())
    } catch {
      return undefined
    }
  }
}

async function challengedAccount(runtime: AuthRuntime, headers: Headers) {
  const context = await runtime.auth.$context
  const signed = cookieValue(headers, context.createAuthCookie("two_factor").name)
  const challenge = signed?.slice(0, signed.lastIndexOf("."))
  if (!challenge) return undefined
  // The identifier is random and stored server-side, so a forged cookie finds no account.
  const stored = await context.internalAdapter.findVerificationValue(challenge)
  if (!stored || new Date(stored.expiresAt).getTime() <= Date.now()) return undefined
  return validUuid(stored.value) ? stored.value : undefined
}

async function attemptSubject(runtime: AuthRuntime, path: string, headers: Headers, body: string) {
  if (path === "/api/auth/sign-in/email") {
    const email = submittedEmail(body)
    return email ? "email:" + email : "anonymous"
  }
  const account = (await readSession(runtime, headers))?.user.id ?? await challengedAccount(runtime, headers)
  return account ? "account:" + account : "anonymous"
}

/**
 * Better Auth keys its limits by IP address. Supply a private IPv6 address derived from the
 * targeted account, so one account's attempts never spend another's budget.
 */
export async function attemptSource(runtime: AuthRuntime, path: string, headers: Headers, body: string) {
  const subject = await attemptSubject(runtime, path, headers, body)
  const digest = createHmac("sha256", runtime.secret).update("auth-attempts\0" + subject).digest("hex")
  return ("fd" + digest.slice(0, 30)).match(/.{4}/g)!.join(":")
}
