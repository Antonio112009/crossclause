// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { aiPurposes, disabledAiPolicy, parseAiPolicy, parseAiRoutes, parsePounds, supportedAiRoutes } from "@/lib/ai-policy"
import { saveAiPolicy } from "@/server/ai-policy"
import { modelCatalogue } from "@/server/model-catalogue"
import { readOrganisation, validUuid } from "@/server/organisations"

function requestedPolicy(form: FormData) {
  function single(name: string) {
    const values = form.getAll(name)
    return values.length === 1 && typeof values[0] === "string" ? values[0] : ""
  }
  function integer(name: string) {
    const value = single(name)
    return /^\d+$/.test(value) ? Number(value) : null
  }
  const monthlyPence = parsePounds(single("monthlyPounds"))
  const runPence = parsePounds(single("runPounds"))
  if (monthlyPence === null || runPence === null || runPence > monthlyPence) return "invalidBudget"
  if (!form.has("projectIds") || !form.has("purposes")) return "missingScope"
  const provider = single("provider")
  const catalogue = modelCatalogue()
  const routed = provider === "openai" || (provider === "compatible" && catalogue.some(model => model.id.startsWith("compatible-")))
  const allowed = new Set(["provider", "purposes", "projectIds", "fields", "maxBytes", "retentionDays", "monthlyPounds", "runPounds"])
  if (routed) {
    allowed.add("defaultModel")
    allowed.add("defaultDepth")
    allowed.add("choices")
    for (const purpose of aiPurposes) {
      allowed.add("model." + purpose)
      allowed.add("depth." + purpose)
    }
  }
  for (const name of form.keys()) {
    if (!name.startsWith("$ACTION_") && !allowed.has(name)) return "invalid"
  }
  const overrides = (key: "model" | "depth") => Object.fromEntries(
    aiPurposes.map(task => [task, single(key + "." + task)]).filter(([, value]) => value !== "inherit"))
  const depths = overrides("depth")
  const defaultDepth = single("defaultDepth")
  const routes = routed ? parseAiRoutes({
    defaultModel: single("defaultModel"),
    overrides: overrides("model"),
    ...(form.has("choices") && { choices: form.getAll("choices") }),
    ...(defaultDepth !== "auto" && { defaultDepth }),
    ...(Object.keys(depths).length && { depths }),
  }) : undefined
  if (routes === null) return "invalidRoutes"
  const policy = parseAiPolicy({
    enabled: true, provider, ...(routes && { routes }), purposes: form.getAll("purposes"),
    projectIds: form.getAll("projectIds"), fields: form.getAll("fields"),
    maxBytes: integer("maxBytes"), retentionDays: integer("retentionDays"), monthlyPence, runPence,
  })
  if (!policy) return "invalid"
  return supportedAiRoutes(policy, catalogue) ? policy : "invalidRoutes"
}

export async function setAiPermissions(organisationId: string, version: number, decision: "save" | "revoke",
  _previous: string | null, form: FormData) {
  const t = await getTranslations("aiPermissions")
  if (typeof organisationId !== "string" || !validUuid(organisationId) || !Number.isSafeInteger(version) || version < 0 ||
      (decision !== "save" && decision !== "revoke") || !(form instanceof FormData)) return t("invalid")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => null)
  if (organisation?.role !== "owner") return t("unavailable")
  const policy = decision === "revoke" ? disabledAiPolicy() : requestedPolicy(form)
  if (typeof policy === "string") return t(policy)
  const saved = await saveAiPolicy(pool, scope, version, policy).catch(() => undefined)
  if (saved === undefined) return t("unavailable")
  if (!saved) return t("reopen")
  revalidatePath(`/workspace/${organisationId}/ai`)
  return null
}
