// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { targetTitle } from "@/lib/contract"
import { contractRevisionNumber } from "@/lib/contract-links"
import { draftingBriefFields } from "@/lib/drafting-brief"
import { projectTemplateClauseTextLimit, projectTemplateDraftingFields, projectTemplateHeadingRows, projectTemplateWordingLimit, type ProjectTemplateHeadings } from "@/lib/project-template-outlines"
import { readContractSnapshot } from "@/server/contract-snapshots"
import { contractTitleLimit, readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { listProjectTemplates } from "@/server/project-templates"
import { addProjectTemplateContract, changeProjectTemplateAvailability, saveProjectTemplate } from "../../actions"
import { publishProjectOutline } from "./actions"
import { TemplateAvailabilityForm, TemplateOutlineForm } from "./form"

export default async function ProjectOutlineLibrary({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ template?: string | string[]; version?: string | string[]; contract?: string | string[]; snapshot?: string | string[]; manage?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const { template: requested, version: requestedVersion, contract: sourceContract, snapshot: sourceSnapshot, manage } = await searchParams
  const version = requestedVersion === undefined ? undefined : contractRevisionNumber(requestedVersion)
  const fromSnapshot = sourceContract !== undefined || sourceSnapshot !== undefined
  if (![organisationId, projectId].every(validUuid) ||
    (manage !== undefined && (manage !== "withdrawn" || requested === undefined || version === undefined)) ||
    version === null || (version !== undefined && requested === undefined) ||
    (requested !== undefined && (typeof requested !== "string" || !validUuid(requested))) ||
    (fromSnapshot && (requested !== undefined || typeof sourceContract !== "string" || typeof sourceSnapshot !== "string" ||
      !validUuid(sourceContract) || !validUuid(sourceSnapshot)))) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || project.archivedAt || (organisation?.role !== "owner" && organisation?.role !== "editor")) notFound()
  const canManage = organisation.role === "owner"
  if (manage && !canManage) notFound()
  let source: (ProjectTemplateHeadings & { id: string; name: string; revision: number }) | null = null
  if (typeof sourceContract === "string" && typeof sourceSnapshot === "string") {
    const sourceScope = { ...scope, contractId: sourceContract }
    const snapshot = await readContractSnapshot(pool, sourceScope, sourceSnapshot).catch(() => undefined)
    if (snapshot === undefined) return <IdentityUnavailable />
    if (!snapshot) notFound()
    const saved = await readContract(pool, sourceScope, snapshot.revision).catch(() => undefined)
    if (saved === undefined) return <IdentityUnavailable />
    if (!saved?.canEdit) notFound()
    source = { id: snapshot.id, name: snapshot.name, revision: snapshot.revision,
      headings: saved.draft.order.map(clause => targetTitle(clause, saved.draft.clauses)),
      headingDepths: [...clauseOutline(saved.draft).values()].map(entry => entry.depth) }
  }
  const templates = source ? [] : await listProjectTemplates(pool, scope, canManage).catch(() => undefined)
  if (!templates) return <IdentityUnavailable />
  const available = templates.filter(item => !item.withdrawn)
  const withdrawn = templates.filter(item => item.withdrawn)
  const candidates = manage ? withdrawn : available
  const selectedId = requested?.toLowerCase() ?? candidates[0]?.id
  const selected = candidates.filter(item => item.id === selectedId && (version === undefined || item.version === version))
    .sort((left, right) => right.version - left.version)[0]
  if (requested !== undefined && !selected) notFound()

  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const library = projectHref + "/templates/project"
  const formId = randomUUID()
  const save = saveProjectTemplate.bind(null, organisationId, projectId, formId)
  const [t, text, brief, { draftingBrief, governingLawFields, project: projectMessages, projectTemplates }] = await Promise.all([
    getTranslations("projectTemplateVersion"), getTranslations("projectTemplates"), getTranslations("draftingBrief.fields"), getMessages(),
  ])
  const requiredSectionLabels = { title: t("requiredSections"), instruction: t("requiredSectionInstruction") }
  const draftingDefaultLabels = { transactionType: t("transactionType"), ourRole: t("ourRole") }
  const wordingLabels = { title: t("clauseWording"),
    instruction: t("wordingInstruction", { perClause: projectTemplateClauseTextLimit, total: projectTemplateWordingLimit }),
    detached: t("detachedWording") }
  if (source) return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider messages={{ draftingBrief, governingLawFields, project: projectMessages, projectTemplates }}>
    <Link href={library} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {text("title")}
    </Link>
    <header className="workspace-intro"><h1>{text("fromSnapshot")}</h1>
      <p>{source.name} · {text("revision", { revision: source.revision })}</p>
    </header>
    <TemplateOutlineForm key={source.id} action={save} sourceOutline={source} indentation={t("indentation")} requiredSectionLabels={requiredSectionLabels} draftingDefaultLabels={draftingDefaultLabels} wordingLabels={wordingLabels} />
  </NextIntlClientProvider></WorkspaceShell>
  const nested = selected?.headingDepths?.some(depth => depth > 0)
  return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider messages={{ draftingBrief, governingLawFields, project: projectMessages, projectTemplates }}>
    <Link href={projectHref + "/templates"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {text("starters")}
    </Link>
    <header className="workspace-intro"><h1>{text("title")}</h1><p>{project.name}</p></header>
    {selected ? <div className="template-library">
      <nav aria-label={text("list")}>
        <ul className="template-list">{available.map(template => <li key={`${template.id}:${template.version}`}>
          <Link href={`${library}?${new URLSearchParams({ template: template.id, version: String(template.version) })}`}
            aria-current={template.id === selected.id && template.version === selected.version ? "page" : undefined}>
            {template.name} · {t("version", { number: template.version })}
          </Link>
        </li>)}</ul>
      </nav>
      <section className="template-preview" aria-labelledby="selected-project-template">
        <header><h2 id="selected-project-template">{selected.name}</h2><p>{t("version", { number: selected.version })}</p></header>
        {selected.purpose && <p>{selected.purpose}</p>}
        {selected.draftingDefaults && Object.keys(selected.draftingDefaults).length > 0 &&
          <section aria-labelledby="project-template-defaults">
            <h3 id="project-template-defaults">{t("draftingDefaults")}</h3>
            <dl>{projectTemplateDraftingFields.map(({ name }) => {
              const value = selected.draftingDefaults?.[name]
              return value && <div key={name}><dt>{draftingDefaultLabels[name]}</dt><dd>{value}</dd></div>
            })}</dl>
          </section>}
        <section aria-labelledby="project-template-outline"><h3 id="project-template-outline">{text("outline")}</h3>
          <ol className={nested ? "template-numbered-outline" : undefined} role="list">
            {projectTemplateHeadingRows(selected).map(({ heading, depth, number }, index) =>
              <li key={number} style={depth ? { marginInlineStart: Math.min(depth, 6) * 12 } : undefined}>
                {nested ? number + ". " : ""}{heading}
                {selected.requiredSections?.includes(index + 1) && <span className="font-medium"> · {t("requiredSection")}</span>}
                {selected.clauseTexts?.[index] && <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{selected.clauseTexts[index]}</p>}
              </li>)}
          </ol>
        </section>
        {selected.requiredFields.length > 0 && <section aria-labelledby="project-template-inputs">
          <h3 id="project-template-inputs">{text("inputs")}</h3>
          <ul>{draftingBriefFields.filter(field => selected.requiredFields.includes(field.name))
            .map(({ name }) => <li key={name}>{brief(name)}</li>)}</ul>
        </section>}
        {selected.withdrawn
          ? <p role="status">{text("withdrawn")}</p>
          : <DraftCreationForm key={`${selected.id}:${selected.version}`} createLabel={text("createFromOutline")} nameLimit={contractTitleLimit}
            action={addProjectTemplateContract.bind(null, organisationId, projectId, randomUUID(), selected.id, selected.version)} />}
        {!selected.withdrawn && selected.latestVersion === selected.version && <details className="workspace-projects">
          <summary>{t("edit")}</summary>
          <TemplateOutlineForm key={selected.id + ":" + selected.version + ":" + selected.availabilityVersion}
            initial={selected} indentation={t("indentation")} requiredSectionLabels={requiredSectionLabels} draftingDefaultLabels={draftingDefaultLabels} wordingLabels={wordingLabels} submitLabel={t("publish")} action={publishProjectOutline.bind(null, organisationId, projectId,
              selected.id, selected.version, selected.availabilityVersion, randomUUID())} />
        </details>}
        {canManage && <TemplateAvailabilityForm key={`${selected.id}:${selected.version}:${selected.availabilityVersion}`}
          withdrawn={selected.withdrawn} action={changeProjectTemplateAvailability.bind(null, organisationId, projectId,
            selected.id, selected.version, selected.availabilityVersion, randomUUID(), !selected.withdrawn)} />}
      </section>
    </div> : <p className="projects-empty">{text(withdrawn.length ? "noActive" : "empty")}</p>}
    {canManage && withdrawn.length > 0 && <section className="workspace-projects" aria-labelledby="withdrawn-template-title">
      <h2 id="withdrawn-template-title">{text("withdrawnVersions")}</h2>
      <ul className="template-list">{withdrawn.map(template => <li key={`${template.id}:${template.version}`}>
        <Link href={`${library}?${new URLSearchParams({ template: template.id, version: String(template.version), manage: "withdrawn" })}`}
          aria-current={selected?.id === template.id && selected.version === template.version ? "page" : undefined}>
          {template.name} · {t("version", { number: template.version })}
        </Link>
      </li>)}</ul>
    </section>}
    <details className="workspace-projects">
      <summary>{text("create")}</summary>
      <TemplateOutlineForm key={formId} action={save} indentation={t("indentation")} requiredSectionLabels={requiredSectionLabels} draftingDefaultLabels={draftingDefaultLabels} wordingLabels={wordingLabels} />
    </details>
  </NextIntlClientProvider></WorkspaceShell>
}
