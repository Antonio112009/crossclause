// SPDX-License-Identifier: AGPL-3.0-only
export class ConfigurationError extends Error {}

export function requiredSetting(name: string, env: NodeJS.ProcessEnv = process.env) {
  const value = env[name]?.trim()
  if (!value) throw new ConfigurationError("Missing required setting " + name)
  return value
}

export function databaseSetting(name: string, env: NodeJS.ProcessEnv = process.env) {
  const value = requiredSetting(name, env)
  if (!URL.canParse(value) || !["postgres:", "postgresql:"].includes(new URL(value).protocol)) {
    throw new ConfigurationError("Expected a PostgreSQL connection URL in " + name)
  }
  return value
}

export function hasIdentitySettings(env: NodeJS.ProcessEnv = process.env) {
  return ["CROSSCLAUSE_ORIGIN", "CROSSCLAUSE_AUTH_SECRET", "CROSSCLAUSE_AUTH_DATABASE_URL", "CROSSCLAUSE_DATABASE_URL"]
    .some(name => Boolean(env[name]?.trim()))
}

export function authSettings(env: NodeJS.ProcessEnv = process.env) {
  const originSetting = requiredSetting("CROSSCLAUSE_ORIGIN", env)
  const origin = URL.canParse(originSetting) ? new URL(originSetting) : null
  const loopback = origin && ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)
  if (!origin || !["https:", ...(loopback ? ["http:"] : [])].includes(origin.protocol) ||
    origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new ConfigurationError("Expected an HTTPS origin or a loopback HTTP origin in CROSSCLAUSE_ORIGIN")
  }
  const secret = requiredSetting("CROSSCLAUSE_AUTH_SECRET", env)
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new ConfigurationError("CROSSCLAUSE_AUTH_SECRET must contain at least 32 bytes")
  }
  return {
    origin: origin.origin,
    secret,
    authDatabaseUrl: databaseSetting("CROSSCLAUSE_AUTH_DATABASE_URL", env),
    applicationDatabaseUrl: databaseSetting("CROSSCLAUSE_DATABASE_URL", env),
  }
}
