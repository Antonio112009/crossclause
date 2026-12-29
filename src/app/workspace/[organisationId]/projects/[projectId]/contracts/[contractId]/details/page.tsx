// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { governingLawName } from "@/lib/governing-law"
import { projectFoldersHref } from "@/lib/project-folders"
import { listContractTags } from "@/server/contract-tags"
import { listProjectContractEntries, readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { browseProjectFolders } from "@/server/project-folders"

export default async function ContractDetails({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()
  const project = `/workspace/${organisationId}/projects/${projectId}`
  const href = project + "/contracts/" + contractId
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const entries = await listProjectContractEntries(pool, scope, contractId).catch(() => null)
  if (!entries) return <IdentityUnavailable />
  const [entry] = entries
  if (!entry) notFound()
  const [contract, folder, tags] = await Promise.all([
    readContract(pool, scope, entry.revision).catch(() => undefined),
    browseProjectFolders(pool, scope, entry.folderId).catch(() => null),
    listContractTags(pool, scope, contractId).catch(() => null),
  ])
  if (contract === undefined) return <IdentityUnavailable />
  if (!contract) notFound()
  const [t, labels] = await Promise.all([getTranslations("editorFile"), getTranslations("project")])
  const fields: [string, string | undefined | null][] = [[t("law"), governingLawName(contract.governingLaw)]]
  if (contract.canEdit) {
    const brief = contract.draftingBrief
    fields.push([t("language"), brief.documentLanguage], [t("type"), brief.transactionType], [t("party"), brief.otherParty])
  }
  fields.push([t("folder"), folder ? [t("root"), ...folder.path.map(item => item.name)].join(" / ") : t("unavailable")])
  if (entry.reviewStatus) fields.push([labels("reviewStatus"), labels(`reviewStatuses.${entry.reviewStatus}`)])
  fields.push([t("tags"), tags ? tags.get(contractId)?.join(" · ") : t("unavailable")])

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" />{t("back")}</Link>
    <header className="workspace-intro">
      <h1 className="wrap-anywhere">{contract.title}</h1>
      <p>{t("revision", { revision: contract.revision })}</p>
    </header>
    <section className="workspace-projects" aria-labelledby="contract-details">
      <h2 id="contract-details">{t("details")}</h2>
      <dl className="divide-y divide-border">
        {fields.map(([name, value]) => <div key={name} className="grid gap-1 py-3 sm:grid-cols-[14rem_1fr]">
          <dt className="text-sm text-slate-600">{name}</dt>
          <dd className="wrap-anywhere">{value || t("empty")}</dd>
        </div>)}
      </dl>
      {contract.canEdit && <nav aria-label={t("details")} className="mt-4 flex flex-wrap gap-5">
        <Link className="workspace-back" href={href + "/settings"}>{t("settings")}</Link>
        <Link className="workspace-back" href={href + "/tags"}>{t("manageTags")}</Link>
        <Link className="workspace-back" href={projectFoldersHref(project, entry.folderId ?? undefined)}>{t("folders")}</Link>
      </nav>}
    </section>
  </WorkspaceShell>
}
