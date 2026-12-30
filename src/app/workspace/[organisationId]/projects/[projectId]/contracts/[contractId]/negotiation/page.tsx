// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { NegotiationWorkspace } from "@/components/negotiation-workspace"
import english from "@/i18n/messages/en-GB.json"
import russian from "@/i18n/messages/ru.json"
import { modelFor } from "@/lib/model-chat"
import { modelChatOptions } from "@/server/model-chat"
import { negotiationsEnabled, readNegotiation } from "@/server/negotiation"
import { readHistory } from "@/server/negotiation-history"
import { validUuid } from "@/server/organisations"
import { analyseReturn, checkStrategy, pastRounds, refreshLedger, roundDetails, saveRound, saveRules, sentVersion, shareOffer } from "./actions"
import "@/app/negotiation.css"

export default async function NegotiationPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (!negotiationsEnabled() || ![organisationId, projectId, contractId].every(validUuid)) notFound()
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const identity = await workspaceIdentity(organisationId, href + "/negotiation")
  if (!identity) return <IdentityUnavailable />
  const scope = { actorId: identity.actor.id, organisationId, projectId, contractId }
  const pool = identity.runtime.applicationPool
  const context = await readNegotiation(pool, scope).catch(() => undefined)
  if (context === undefined) return <IdentityUnavailable />
  if (!context) notFound()
  const [initial, options] = await Promise.all([
    readHistory(pool, scope).catch(() => undefined),
    modelChatOptions(pool, scope).catch(() => undefined),
  ])
  if (initial === undefined) return <IdentityUnavailable />
  if (!initial) notFound()
  const models = options?.purposes.includes("review") && options.purposes.includes("drafting") &&
    options.fields.includes("question") && options.fields.includes("document")
    ? options.models.filter(model => model.id === modelFor("review", options.routes) || options.routes?.choices?.includes(model.id)) : []
  return <NegotiationWorkspace title={context.title} href={href} initial={context.base}
    history={{ initial, refresh: refreshLedger.bind(null, scope), list: pastRounds.bind(null, scope),
      open: roundDetails.bind(null, scope), save: saveRound.bind(null, scope), setRules: saveRules.bind(null, scope),
      assess: checkStrategy.bind(null, scope) }}
    letters={{ "en-GB": english.negotiation.letter, ru: russian.negotiation.letter }}
    models={options && models.length ? { ...options, models } : undefined}
    loadBase={sentVersion.bind(null, scope)} review={analyseReturn.bind(null, scope)} propose={shareOffer.bind(null, scope)} />
}
