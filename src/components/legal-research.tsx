// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ArrowUpRight } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { researchTopics, type LegalResearch, type ResearchSnapshot, type ResearchTopic, type Statute } from "@/lib/legal-research"
import { legalSearchSites } from "@/lib/legal-search"

const licence = "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
const justiceLicence = "https://caselaw.nationalarchives.gov.uk/open-justice-licence/version/2"
const statuteHost = new URL(legalSearchSites.legislation.address).hostname
const caseHost = new URL(legalSearchSites.judgment.address).hostname

export function ResearchDisclosure({ topic, assessment }: { topic?: ResearchTopic; assessment?: string | null }) {
  const t = useTranslations("legalResearch")
  const search = topic && researchTopics[topic]
  return <div className="research-disclosure document-chat-speaker">
    <p>{t("lookupHelp")}</p>
    {search && <>
      <p><strong>{statuteHost}</strong> · {t("sections", { act: search.act, sections: search.sections.join(", ") })}</p>
      <p>{assessment ? t("assessment", { date: assessment }) : t("missingDate")}</p>
      <p><strong>{caseHost}</strong> · <bdi>{search.query}</bdi></p>
    </>}
  </div>
}

function Citation({ url, title, online }: { url: string; title: string; online: boolean }) {
  return online
    ? <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      <bdi>{title}</bdi>&nbsp;<ArrowUpRight aria-hidden="true" className="inline size-3.5" />
    </a>
    : <bdi>{title}</bdi>
}

function StatutorySection({ statute, online, cited }: { statute: Statute; online: boolean; cited?: boolean }) {
  const t = useTranslations("legalResearch")
  return <div className="research-section" data-statute={statute.id}>
    <p><strong>{statute.id}</strong> · <Citation title={statute.title} url={statute.url} online={online} /></p>
    {cited && <p className="text-xs font-semibold" data-risk-source={statute.id}>{t("risk")}</p>}
    {statute.outstanding && <p className="text-xs font-semibold">{t("outstanding")}</p>}
    <details>
      <summary>{t("read", { id: statute.id })}</summary>
      <p className="document-chat-speaker">{t("modified", { date: statute.modified })}</p>
      <blockquote className="whitespace-pre-wrap" lang="en">{statute.text}</blockquote>
    </details>
  </div>
}

function CrownCredit({ online }: { online: boolean }) {
  const t = useTranslations("legalResearch")
  return <p className="document-chat-speaker">
    <Citation title={t("licence")} url={licence} online={online} />
  </p>
}

export function ResearchEvidence({ snapshot, online }: { snapshot: ResearchSnapshot | LegalResearch; online: boolean }) {
  const t = useTranslations("legalResearch")
  const format = useFormatter()
  const sources = "sources" in snapshot ? snapshot.sources : undefined
  const { assessment, topic, retrieved, statutes, cases } = snapshot
  return <div className="research-evidence" data-research={sources ? "answer" : "preview"}>
    <div>
      <strong>{t(topic)}</strong>
      <p className="document-chat-speaker">{t("assessment", { date: assessment })}</p>
      <p className="document-chat-speaker">{t("retrieved", { date: format.dateTime(new Date(retrieved),
        { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) })}</p>
    </div>
    <p>{t(sources ? "check" : "modelInput")}</p>
    {statutes.map(section => <StatutorySection key={section.id} statute={section} online={online} cited={sources?.includes(section.id)} />)}
    <CrownCredit online={online} />
    <div className="research-cases">
      <strong>{t("cases")}</strong>
      <p className="document-chat-speaker">{t("caseNotice")}</p>
      {cases?.length ? cases.map(item => <div key={item.url}>
        <Citation title={item.title} url={item.url} online={online} />
        <p className="document-chat-speaker">{item.citation} · <time dateTime={item.date}>{item.date}</time></p>
      </div>) : <p>{t(cases === null ? "caseError" : "noCases")}</p>}
      {!!cases?.length && <p className="document-chat-speaker">
        <Citation title={t("caseLicence")} url={justiceLicence} online={online} />
      </p>}
    </div>
  </div>
}

export function EditEvidence({ snapshot, sources, online }: { snapshot: LegalResearch; sources: string[]; online: boolean }) {
  const t = useTranslations("legalResearch")
  return <div className="research-evidence">
    <strong>{t("editSources")}</strong>
    {snapshot.statutes.filter(item => sources.includes(item.id)).map(item =>
      <div key={item.id} data-edit-source={item.id}><StatutorySection statute={item} online={online} /></div>)}
    <CrownCredit online={online} />
  </div>
}
