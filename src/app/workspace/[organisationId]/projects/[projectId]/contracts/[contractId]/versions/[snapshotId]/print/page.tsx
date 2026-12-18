// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { SnapshotPrintFrame } from "@/components/snapshot-print-frame"
import { validUuid } from "@/server/organisations"
import { readClientSnapshot } from "@/server/client-snapshot"
import { buttonVariants } from "@/components/ui/button"

export default async function SnapshotPrintPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const source = await readClientSnapshot(identity.runtime.applicationPool, scope, snapshotId).catch(() => undefined)
  if (source === undefined) return <IdentityUnavailable />
  if (!source) notFound()

  const versions = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/versions`
  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`${versions}#snapshot-${snapshotId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to version history
    </Link>
    <header className="workspace-intro">
      <h1>Print view</h1>
      <p>{source.draft.title} · {source.snapshot.name} · Revision {source.snapshot.revision}</p>
      <a href={versions + "/" + snapshotId + "/print/word"}
        className={buttonVariants({ variant: "outline", className: "mt-3" })}>Download Word draft</a>
    </header>
    <SnapshotPrintFrame href={`${versions}/${snapshotId}/print/content`} />
  </IdentityShell>
}
