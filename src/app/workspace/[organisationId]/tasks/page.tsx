// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { readOrganisation, validUuid } from "@/server/organisations"
import { TaskCentre } from "./task-centre"

export default async function TasksPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>; searchParams: Promise<{ job?: string | string[]; schedule?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!documentConversationsEnabled() || !validUuid(organisationId)) notFound()
  const { job, schedule } = await searchParams
  const jobId = schedule === undefined && typeof job === "string" && validUuid(job) ? job.toLowerCase() : undefined
  const scheduleId = job === undefined && typeof schedule === "string" && validUuid(schedule) ? schedule.toLowerCase() : undefined
  const query = jobId ? "?job=" + jobId : scheduleId ? "?schedule=" + scheduleId : ""
  const identity = await workspaceIdentity(organisationId, `/workspace/${organisationId}/tasks` + query)
  if (!identity) return <IdentityUnavailable />
  const actorId = identity.actor.id
  const organisation = await readOrganisation(identity.runtime.applicationPool, { actorId, organisationId }).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation || !["owner", "editor"].includes(organisation.role)) notFound()

  return <WorkspaceShell organisationId={organisationId} overview>
    <TaskCentre key={actorId + organisationId + query} organisationId={organisationId} actorId={actorId}
      jobId={jobId} scheduleId={scheduleId} />
  </WorkspaceShell>
}
