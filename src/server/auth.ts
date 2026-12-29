// SPDX-License-Identifier: AGPL-3.0-only
import { passwordMinLength, passwordMaxLength } from "../lib/account-password.ts"
import { APIError, betterAuth } from "better-auth"
import { twoFactor } from "better-auth/plugins"
import { Pool } from "pg"
import { authSettings } from "./config.ts"
import { reportFailure } from "./diagnostics.ts"

export function createAuthRuntime(settings: ReturnType<typeof authSettings>) {
  const authConnection = new URL(settings.authDatabaseUrl)
  authConnection.searchParams.set("options", "-c search_path=crossclause_auth,pg_catalog")
  const authPool = new Pool({ connectionString: authConnection.toString(), connectionTimeoutMillis: 5000 })
  const applicationPool = new Pool({ connectionString: settings.applicationDatabaseUrl, connectionTimeoutMillis: 5000 })
  // An idle client error must not terminate the HTTP process. Request failures are handled at the route boundary.
  authPool.on("error", () => { console.error("Authentication database disconnected") })
  applicationPool.on("error", () => { console.error("Application database disconnected") })
  const auth = betterAuth({
    baseURL: settings.origin,
    trustedOrigins: [settings.origin],
    secret: settings.secret,
    database: authPool,
    logger: { disabled: true },
    onAPIError: {
      onError: error => {
        if (!(error instanceof APIError) || error.statusCode >= 500) reportFailure("authentication", error)
      },
    },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: passwordMinLength, maxPasswordLength: passwordMaxLength },
    session: {
      expiresIn: 8 * 60 * 60,
      updateAge: 10 * 60,
      cookieCache: { enabled: false },
      additionalFields: { factorVerified: { type: "boolean", defaultValue: false, input: false } },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const path = context?.path
            // These plugin handlers create the replacement session after verification.
            const factorVerified = path === "/two-factor/verify-totp" || path === "/two-factor/verify-backup-code"
            // The attempt source is a derived rate-limit key, not the address of the person signing in.
            return { data: { ...session, ipAddress: null, factorVerified } }
          },
        },
      },
    },
    plugins: [twoFactor({ issuer: "Crossclause", trustDeviceMaxAge: 0 })],
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: ["x-crossclause-auth-source"], ipv6Subnet: 128 },
      useSecureCookies: settings.origin.startsWith("https:"),
    },
    rateLimit: {
      enabled: true, storage: "database", window: 60, max: 120,
      customRules: {
        "/sign-in/email": { window: 60, max: 12 },
        "/two-factor/verify-totp": { window: 60, max: 12 },
        "/two-factor/verify-backup-code": { window: 60, max: 12 },
      },
    },
  })
  return { auth, authPool, applicationPool, origin: settings.origin, secret: settings.secret }
}

export type AuthRuntime = ReturnType<typeof createAuthRuntime>
let sharedRuntime: AuthRuntime | undefined

export function getAuthRuntime() {
  return sharedRuntime ??= createAuthRuntime(authSettings())
}


// Open tabs poll the session, so reading it must not count as activity.
export function readSession(runtime: AuthRuntime, headers: Headers) {
  return runtime.auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } }).catch(error => {
    reportFailure("authentication", error)
    throw error
  })
}

export function extendSession(runtime: AuthRuntime, headers: Headers) {
  return runtime.auth.api.getSession({ headers, query: { disableCookieCache: true }, returnHeaders: true })
}

export function hasConfirmedFactor(identity: NonNullable<Awaited<ReturnType<typeof readSession>>>) {
  return identity.user.twoFactorEnabled === true && identity.session.factorVerified === true
}
