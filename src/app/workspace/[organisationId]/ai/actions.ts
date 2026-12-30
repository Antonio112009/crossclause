// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { disabledAiPolicy, parseAiPolicy, parsePounds } from "@/lib/ai-policy"
import { saveAiPolicy } from "@/server/ai-policy"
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
  return parseAiPolicy({
    enabled: true, provider: single("provider"), purposes: form.getAll("purposes"),
    projectIds: form.getAll("projectIds"), fields: form.getAll("fields"),
    maxBytes: integer("maxBytes"), retentionDays: integer("retentionDays"), monthlyPence, runPence,
  }) ?? "invalid"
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
