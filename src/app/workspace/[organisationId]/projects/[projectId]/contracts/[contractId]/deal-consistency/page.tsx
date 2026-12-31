// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { DealConsistency } from "@/components/deal-consistency"
import { ProposalScope } from "@/components/proposal-impact"
import { IdentityUnavailable } from "@/components/identity-shell"
import { modelFor } from "@/lib/model-chat"
import { dealEnabled, loadDeal } from "@/server/deal-consistency"
import { modelChatOptions } from "@/server/model-chat"
import { validUuid } from "@/server/organisations"
import { compareDeal, inspectVersion, proposeDeal, refreshDeal, saveDealDecision } from "./actions"
import "@/app/deal-consistency.css"

export default async function DealPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (!dealEnabled() || ![organisationId, projectId, contractId].every(validUuid)) notFound()
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const identity = await workspaceIdentity(organisationId, href + "/deal-consistency")
  if (!identity) return <IdentityUnavailable />
  const scope = { actorId: identity.actor.id, organisationId, projectId, contractId }
  const pool = identity.runtime.applicationPool
  const initial = await loadDeal(pool, scope).catch(() => undefined)
  if (initial === undefined) return <IdentityUnavailable />
  if (!initial) notFound()
  const options = await modelChatOptions(pool, scope).catch(() => undefined)
  const models = options?.purposes.includes("review") && options.fields.includes("deal") &&
    options.fields.includes("question") && options.fields.includes("document")
    ? options.models.filter(model => model.id === modelFor("review", options.routes) || options.routes?.choices?.includes(model.id)) : []
  return <ProposalScope value={{ organisationId, actorId: identity.actor.id, agreement: { projectId, contractId, revision: initial.current.revision } }}>
    <DealConsistency href={href} initial={initial} models={options && models.length ? { ...options, models } : undefined}
      plan={proposeDeal.bind(null, scope)} decide={saveDealDecision.bind(null, scope)}
      version={inspectVersion.bind(null, scope)} review={compareDeal.bind(null, scope)} refresh={refreshDeal.bind(null, scope)} />
  </ProposalScope>
}
