// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { contractLink, draftingAnswerRationaleLink } from "@/lib/contract-links"
import { draftingQuestionCopy, conditionalDraftingQuestions, contractDraftingQuestions, deepDraftingQuestions } from "@/lib/drafting-questions"
import { isDraftingQuestionKey, readDraftingDecisionHistory } from "@/server/drafting-decisions"
import { validUuid } from "@/server/organisations"

export default async function DraftingDecisionHistoryPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{
    question?: string | string[]; before?: string | string[]; beforeQuestion?: string | string[]; entry?: string | string[]
  }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { question, before: beforeId, beforeQuestion, entry } = await searchParams
  if (![organisationId, projectId, contractId].every(validUuid) || (question !== undefined && !isDraftingQuestionKey(question))) notFound()
  const before = typeof beforeId === "string" && validUuid(beforeId) && isDraftingQuestionKey(beforeQuestion)
    ? { id: beforeId, question: beforeQuestion } : undefined
  if (!before && (beforeId !== undefined || beforeQuestion !== undefined)) notFound()
  if (entry !== undefined && (typeof entry !== "string" || !validUuid(entry) || !question || before)) notFound()

  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const history = await readDraftingDecisionHistory(identity.runtime.applicationPool, scope, { question, before, entry })
    .catch(() => undefined)
  if (history === undefined) return <IdentityUnavailable />
  if (!history) notFound()

  const [t, format, language, home] = await Promise.all([
    getTranslations("draftingDecisions.history"), getFormatter(), getLocale(), getTranslations("home"),
  ])
  const contract = "/workspace/" + organisationId + "/projects/" + projectId + "/contracts/" + contractId
  const href = contract + "/decisions"
  const questionSearch = new URLSearchParams()
  if (question) questionSearch.set("question", question)
  const currentQuestionHref = questionSearch.size ? href + "?" + questionSearch : href
  const olderSearch = new URLSearchParams(questionSearch)
  if (history.older) {
    olderSearch.set("before", history.older.id)
    olderSearch.set("beforeQuestion", history.older.question)
  }
  const [questionText, catalogue] = await Promise.all([getTranslations("draftingDecisions"), getTranslations("questionCatalogue")])
  const questions = new Map([
    ...contractDraftingQuestions(history.starterId, history.starterVersion),
    ...conditionalDraftingQuestions,
    ...deepDraftingQuestions,
  ].map(item => [item.id, draftingQuestionCopy(item, "text", questionText, catalogue)]))
  const questionTitle = (id: string) => questions.get(id) ?? t("unknownQuestion", { id })

  return <IdentityShell wide language={language} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={contract + "/versions"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      <p>{history.title}</p>
      {question && <>
        <p>{questionTitle(question)}</p>
        <a className="stored-project-link" href={entry ? currentQuestionHref : href}>
          {t(entry ? "allForQuestion" : "allQuestions")}
        </a>
      </>}
    </header>
    {history.entries.length ? <ol className="organisation-list" aria-label={t("entries")}>
      {history.entries.map(entry => <li className="version-row" key={entry.question + ":" + entry.id}>
        <div className="organisation-title">
          {!question && <strong>{questionTitle(entry.question)}</strong>}
          <span>{t("states." + entry.state)} · {entry.author} · {" "}
            <time dateTime={entry.recordedAt}>{format.dateTime(new Date(entry.recordedAt), {
              dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
            })} UTC</time>
          </span>
          {entry.body && <p className="clause-note-body">{entry.body}</p>}
          <Link className="stored-project-link" prefetch={false}
            href={contractLink(contract, { revision: entry.revision, clause: entry.clause ?? undefined })}>
            {entry.clause ? t("recordedClause", { revision: entry.revision }) : t("recordedRevision", { revision: entry.revision })}
          </Link>
          {history.canEdit && entry.state === "answered" && entry.clause && <Link className="stored-project-link" prefetch={false}
            href={draftingAnswerRationaleLink(contract, { ...entry, clause: entry.clause })}>
            {questionText("useInRationale")}
          </Link>}
        </div>
      </li>)}
    </ol> : <p className="projects-empty">{t("empty")}</p>}
    {(before || history.older) && <nav aria-label={t("pagination")} className="flex flex-wrap gap-4 py-4">
      {before && <a className="stored-project-link" href={currentQuestionHref}>{t("newest")}</a>}
      {history.older && <a className="stored-project-link" href={href + "?" + olderSearch}>{t("older")}</a>}
    </nav>}
  </IdentityShell>
}
