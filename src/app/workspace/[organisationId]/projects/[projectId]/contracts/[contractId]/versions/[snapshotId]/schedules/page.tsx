// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider, useTranslations } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { contractLink } from "@/lib/contract-links"
import { validUuid } from "@/server/organisations"
import { readSnapshotScheduleRegister, type ScheduleDependency } from "@/server/snapshot-schedules"
import { changeSnapshotSchedule } from "../../actions"
import { ScheduleForm } from "./schedule-form"

function IndirectLinks({ items, projectHref, id, heading }: {
  items: ScheduleDependency[]; projectHref: string; id: string; heading: string
}) {
  const t = useTranslations("snapshotSchedules")
  const copyText = useTranslations("snapshotCopy")
  if (!items.length) return null
  return <section className="workspace-projects" aria-labelledby={id}>
    <h2 id={id}>{heading}</h2>
    <ul className="organisation-list">
      {items.map(({ item, via }) => <li key={`${item.contractId}:${item.snapshotId}`} className="version-row">
        <div className="organisation-title">
          <strong>{item.title}</strong>
          <span>{t("snapshot", { name: item.name, revision: item.revision })}</span>
          <span>{t("via", { path: via.map(snapshot => copyText("scheduleOption", snapshot)).join(" → ") })}</span>
        </div>
        <Link prefetch={false} href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
          aria-label={t("openItem", { title: item.title, revision: item.revision })}>{t("openRevision")}</Link>
      </li>)}
    </ul>
  </section>
}

export default async function ScheduleRegisterPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const versionsHref = `${projectHref}/contracts/${contractId}/versions`
  const identity = await workspaceIdentity(organisationId, `${versionsHref}/${snapshotId}/schedules`)
  if (!identity) return <IdentityUnavailable />
  const register = await readSnapshotScheduleRegister(identity.runtime.applicationPool,
    { organisationId, projectId, contractId, snapshotId, actorId: identity.actor.id }).catch(() => undefined)
  if (register === undefined) return <IdentityUnavailable />
  if (!register) notFound()
  const { agreement, links, candidates, usedBy, indirectSchedules, indirectAgreements } = register
  const [t, copyText, historyText, { snapshotSchedules }] = await Promise.all([
    getTranslations("snapshotSchedules"), getTranslations("snapshotCopy"), getTranslations("draftingDecisions.history"), getMessages(),
  ])

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}><NextIntlClientProvider messages={{ snapshotSchedules }}>
    <Link href={`${versionsHref}#snapshot-${snapshotId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {historyText("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1>
      <p>{copyText("scheduleOption", { title: agreement.title, name: agreement.name, revision: agreement.revision })}</p>
    </header>
    <section className="workspace-projects" aria-labelledby="linked-schedules-title">
      <h2 id="linked-schedules-title">{t("schedules")}</h2>
      {links.length ? <ul className="organisation-list">
        {links.map(item => <li key={item.linkId} className="version-row">
          <div className="organisation-title">
            <strong>{item.title}</strong>
            <span>{t("snapshot", { name: item.name, revision: item.revision })}</span>
            {item.headRevision > item.revision && <span>{t("newer", { revision: item.headRevision })}</span>}
          </div>
          <div className="version-actions">
            <Link href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
              aria-label={t("openItem", { title: item.title, revision: item.revision })}>{t("openSchedule")}</Link>
            {agreement.canEdit && <ScheduleForm label={t("remove")}
              action={changeSnapshotSchedule.bind(null, organisationId, projectId, contractId, snapshotId, "unlink", item.linkId)} />}
          </div>
        </li>)}
      </ul> : <p className="projects-empty">{t("noSchedules")}</p>}
      {agreement.canEdit && (candidates.length ? <ScheduleForm label={t("link")}
        action={changeSnapshotSchedule.bind(null, organisationId, projectId, contractId, snapshotId, "link", randomUUID())}>
        <div className="identity-input">
          <label htmlFor="schedule-snapshot">{t("field")}</label>
          <select id="schedule-snapshot" name="schedule" required defaultValue="">
            <option value="">{t("choose")}</option>
            {candidates.map(item => <option key={`${item.contractId}:${item.snapshotId}`} value={`${item.contractId}:${item.snapshotId}`}>
              {copyText("scheduleOption", { title: item.title, name: item.name, revision: item.revision })}
            </option>)}
          </select>
        </div>
      </ScheduleForm> : <p className="projects-empty">{t("noCandidates")}</p>)}
    </section>
    <IndirectLinks items={indirectSchedules} projectHref={projectHref} id="indirect-schedules-title" heading={t("indirectSchedules")} />
    <section className="workspace-projects" aria-labelledby="agreements-using-schedule-title">
      <h2 id="agreements-using-schedule-title">{t("agreements")}</h2>
      {usedBy.length ? <ul className="organisation-list">
        {usedBy.map(item => <li key={`${item.contractId}:${item.snapshotId}`} className="version-row">
          <div className="organisation-title">
            <strong>{item.title}</strong>
            <span>{t("snapshot", { name: item.name, revision: item.revision })}</span>
            {item.headRevision > item.revision && <span>{t("newer", { revision: item.headRevision })}</span>}
          </div>
          <Link href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
            aria-label={t("openItem", { title: item.title, revision: item.revision })}>{t("openAgreement")}</Link>
        </li>)}
      </ul> : <p className="projects-empty">{t("noAgreements")}</p>}
    </section>
    <IndirectLinks items={indirectAgreements} projectHref={projectHref} id="indirect-agreements-title" heading={t("indirectAgreements")} />
  </NextIntlClientProvider></WorkspaceShell>
}
