// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useImperativeHandle, useRef, useState, type RefObject } from "react"
import type { ChatSelection, ModelCitationTarget } from "./chat-citation"
import type { LoadScenarioBasis } from "@/lib/scenarios"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, ChevronDown, Copy, SlidersHorizontal } from "lucide-react"
import { askModel } from "@/app/workspace/model-question"
import { AttackFields, AttackSummary } from "@/components/contract-attack"
import { ResearchDisclosure, ResearchEvidence } from "@/components/legal-research"
import { Button } from "@/components/ui/button"
import { ChatClauseContext, coversAgreement, includedClauses, needsClauseChoice, type ClauseSet, type ChatClause } from "./chat-clause-context"
import { ChatReferencePicker } from "./chat-reference-picker"
import { ChatQuotes, includedRanges, type QuoteSet, type QuoteTarget } from "./chat-quotes"
import { quotesCoverBody, wordingSize } from "@/lib/chat-quotes"
import { missingModelSubject } from "@/lib/chat-reference-question"
import type { Editor } from "@tiptap/react"
import type { OrderedDraft } from "@/lib/contract"
import { validAttackRoles } from "@/lib/contract-attack"
import type { ChatPassage, Conversation } from "@/lib/document-conversation"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth, type ModelChatOptions, type ModelQuestion, type ModelResult } from "@/lib/model-chat"
import type { AiPurpose } from "@/lib/ai-policy"
import { researchTopics, suggestTopic, type ResearchTopic } from "@/lib/legal-research"

export type ModelDraft = Pick<ModelQuestion, "question" | "purpose" | "field" | "route" | "depth" | "agent" | "consistency" | "attack"> & {
  research?: ResearchTopic | "auto"
  attachment?: ClauseSet
  passages?: QuoteSet
  interruption?: "denied" | "withheld" | "parked"
}

export function clearModelSources(draft: ModelDraft, interruption: NonNullable<ModelDraft["interruption"]>): ModelDraft {
  return { ...draft, field: draft.agent ? "clause" : "question", attachment: undefined, passages: undefined, interruption }
}

export function reviewDraft(question: string): ModelDraft {
  return { question, purpose: "review", field: "document", consistency: true }
}

export function ModelQuestionPanel({ options, revision, clause, editor, document, documentPending, browse, quoteTarget, citationTarget, loadingCitation,
  contractHref, loadRevision, canResearch, canReview, localDraft, assessment, conversation, saved, resumed, draft, returnToQuestion, update, complete, pending, setPending }: {
  loadRevision?: LoadScenarioBasis
  citationTarget: RefObject<ModelCitationTarget | null>
  loadingCitation: boolean
  contractHref?: string
  quoteTarget: RefObject<QuoteTarget | null>
  options: ModelChatOptions
  revision: number
  clause?: ChatClause
  editor: Editor | null
  document: OrderedDraft
  documentPending: boolean
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  canResearch: boolean
  canReview: boolean
  localDraft: string
  assessment?: string | null
  conversation: string
  saved: boolean
  resumed: boolean
  draft: ModelDraft
  returnToQuestion: (purpose: AiPurpose) => void
  update: (draft: ModelDraft) => void
  complete: (conversation: Conversation) => void
  pending: boolean
  setPending: (value: boolean) => void
}) {
  const t = useTranslations("modelChat")
  const chat = useTranslations("documentChat")
  const research = useTranslations("legalResearch")
  const review = useTranslations("agreementReview")
  const challenge = useTranslations("contractAttack")
  const format = useFormatter()
  const pounds = (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
  const { research: choice, attack, attachment, passages, interruption, ...request } = draft
  const { purpose, question, agent, consistency: reviewing } = request
  const ranges = includedRanges(passages)
  const source = passages ?? attachment
  const included = includedClauses(attachment)
  const multiple = (attachment?.items.length ?? 0) > 1
  const omitted = included?.length === 0 || ranges?.length === 0
  const field = omitted ? "question" : request.field
  const replaceDraft = Boolean(question.trim() && !(attack && question === challenge("prompt")) &&
    !(reviewing && question === review("prompt")))
  const researching = choice !== undefined
  const fixedScope = researching || reviewing
  const topic = choice === "auto" ? suggestTopic(question) ?? attachment?.items[0]?.topic : choice
  const submitLabel = researching ? research("lookup") : t("preview")
  const preset = modelFor(purpose, options.routes)
  const available = options.models.filter(model => model.id === preset || options.routes?.choices?.includes(model.id))
  const selected = available.find(model => model.id === (draft.route ?? preset))
  // Compatible routes can share an origin while using different endpoints or keys.
  const destination = selected?.id.startsWith("compatible-") ? selected.id : selected?.origin
  const wrongDestination = field === "clause" && source && source.destination !== destination
  const missingPermission = source && !options.fields.includes("clause")
  const canPick = !agent && !fixedScope && field !== "document" && options.fields.includes("clause")
  const whole = passages ? quotesCoverBody(passages.wordingSize ?? 0, passages.items.filter(item => item.pin !== "omitted")) :
    coversAgreement(attachment)
  const wholeRestricted = whole && source?.revision === revision && !options.fields.includes("document")
  const allowHistory = !interruption && !fixedScope && !passages && !multiple && !whole && options.fields.includes("history")
  const [includeHistory, setIncludeHistory] = useState(false)
  const historyIncluded = allowHistory && !omitted && includeHistory
  const subject = missingModelSubject({ field, purpose, question })
  const needsReference = !!subject && !historyIncluded
  const hintId = useId()
  const waitingForSave = passages && !omitted && (!saved || documentPending)
  const wholeQuestion = field === "document" && !agent && !reviewing
  const needsChoice = !omitted && (passages ? passages.revision !== revision && (whole || passages.retainedAt !== revision) :
    attachment && (agent ? attachment.revision !== revision : documentPending || needsClauseChoice(attachment, revision)))
  const needsClause = field === "clause" && (!options.fields.includes("clause") || !source || needsChoice)
  const blocked = needsReference || !!interruption || needsClause || wrongDestination || missingPermission || wholeRestricted || waitingForSave || (wholeQuestion && documentPending) ||
    (agent && (!saved || field === "question")) || (researching && (!canResearch || !topic)) ||
    (reviewing && (!canReview || !saved)) || (attack && (!reviewing || !validAttackRoles(attack.protectedParty, attack.opponent) ||
      (attack.focus !== undefined && attack.focus !== clause?.id)))
  const defaultDepth = depthFor(purpose, options.routes)
  const depth = draft.depth ?? defaultDepth
  const [expanded, setExpanded] = useState(false)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const [last, setLast] = useState<{ input: ModelQuestion; result: ModelResult }>()
  function changeContext(field: ModelQuestion["field"], attachment?: ModelDraft["attachment"]) {
    setLast(undefined)
    const next = attachment && { ...attachment, destination: attachment.destination ?? destination,
      total: attachment.total ?? document.order.length }
    if (next && (next.items.length > 1 || next.items[0].pin === "omitted" || coversAgreement(next))) setIncludeHistory(false)
    update({ ...draft, field, attachment: next, interruption: undefined })
  }
  function changeQuotes(next?: QuoteSet) {
    setLast(undefined)
    setIncludeHistory(false)
    const passages = next && { ...next, wordingSize: next.wordingSize ?? wordingSize(document) }
    update({ ...draft, field: next ? "clause" : "question", passages, attachment: undefined, interruption: undefined })
  }
  // Apply to the latest typed question, even when the lookup was slow.
  function addModelReference(selection: ChatSelection) {
    if (!canPick || pending || !saved || documentPending || !prompt.current || !destination || (source && source.destination !== destination)) return
    setIncludeHistory(false)
    if ("attachment" in selection) changeContext("clause", selection.attachment)
    else changeQuotes({ ...selection.passages, destination })
    return prompt.current
  }
  useImperativeHandle(citationTarget, () => addModelReference)
  const input: ModelQuestion = {
    ...request, field, route: selected?.id, depth, conversation, includeHistory: historyIncluded,
    revision: field === "clause" && source ? source.revision : revision,
    ...(ranges?.length && { quotes: ranges }),
    ...(field === "clause" && !agent && { quoteHead: revision }),
    clause: field === "clause" && included?.length === 1 ? included[0] : undefined,
    ...(field === "clause" && included && included.length > 1 && { clauses: included }), ...(topic && { research: topic }),
    ...(attack && { attack: {
      profile: attack.profile, protectedParty: attack.protectedParty.trim(), opponent: attack.opponent.trim(),
      ...(attack.focus && { focus: attack.focus }),
    } }),
  }
  const result = !blocked && last && last.input.question === input.question && last.input.purpose === input.purpose &&
    last.input.revision === input.revision && last.input.clause === input.clause &&
    JSON.stringify(last.input.clauses) === JSON.stringify(input.clauses) &&
    last.input.quoteHead === input.quoteHead && JSON.stringify(last.input.quotes) === JSON.stringify(input.quotes) &&
    last.input.route === input.route && last.input.includeHistory === input.includeHistory &&
    last.input.research === topic && last.input.consistency === reviewing ? last.result : undefined
  const emptyHistory = result?.status === "denied" && result.needsReference
  const canAddSource = canPick && editor && contractHref && saved && !documentPending && destination
  function referenceHint() {
    if (interruption || missingPermission) return
    if (emptyHistory) return t("noEligibleHistory")
    if (!needsReference) return
    if (omitted) return t("restoreReference")
    if (subject === "commitment") return t(canAddSource ? "attachCommitment" : "describeCommitment")
    return t(canAddSource ? "attachSubject" : "describeSubject")
  }
  const hint = referenceHint()
  const { organisationId, projectId, contractId } = options
  async function run(approval?: string) {
    if (pending || loadingCitation || !selected || blocked || emptyHistory || (!approval && result?.status === "preview")) return
    const snapshot = approval && researching && result?.status === "preview" ? result.research : undefined
    if (approval && researching && (!snapshot || snapshot.topic !== topic)) return
    setPending(true)
    try {
      const target = { organisationId, projectId, contractId }
      const answer = snapshot ? await askModel(target, input, approval, snapshot) : await askModel(target, input, approval)
      if (!active.current) return
      if (answer.status === "answered") {
        setIncludeHistory(false)
        setLast(undefined)
        setExpanded(false)
        complete(answer.conversation)
      } else if ((source || agent) && (answer.status === "denied" || answer.status === "withheld")) {
        setIncludeHistory(false)
        setLast(undefined)
        update(clearModelSources(draft, answer.status))
      } else {
        const inconsistent = researching && answer.status === "preview" && answer.research?.topic !== topic
        setLast({ input, result: inconsistent ? { status: "researchUnavailable" } : answer })
        if (answer.status === "preview") requestAnimationFrame(() => preview.current?.scrollIntoView({ block: fixedScope ? "start" : "nearest" }))
      }
    } catch {
      if (active.current) setLast({ input, result: { status: approval ? "uncertain" : "unavailable" } })
    } finally {
      if (active.current) setPending(false)
    }
  }
  return <div className="chat-model">
    {agent && (!saved || (expanded && !researching)) && <p className="document-chat-speaker" role="status">{t(saved ? "agentHelp" : "saveFirst")}</p>}
    {reviewing && (!attack || !saved || !options.purposes.includes("drafting")) && <p className="document-chat-speaker" role="status">
      {saved ? review(options.purposes.includes("drafting") ? "withEdits" : "readOnly") : t("saveFirst")}
    </p>}
    <form className="chat-model-question" onSubmit={event => {
      event.preventDefault()
      void run()
    }} onChange={() => setLast(undefined)}>
      <button type="button" disabled={pending} aria-expanded={expanded} title={selected && selected.provider + " · " + selected.model + " · " + t(depth)} onClick={() => setExpanded(!expanded)}
        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted p-2 text-left hover:border-primary">
        <SlidersHorizontal className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="grid min-w-0 flex-1">
          <span className="font-semibold">{selected ? selected.provider + " · " + selected.model : t("missingModel")}</span>
          <span className="document-chat-speaker">{researching ? research("action") : agent ? t("agent") : t(purpose)} · {t(depth)}</span>
        </span>
        <ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"} aria-hidden="true" />
      </button>
      <div hidden={!expanded} className="grid min-w-0 gap-2">
        {!fixedScope && <p className="document-chat-speaker">{t("privateHistory")}</p>}
        {!fixedScope && <label className="grid gap-1">{t("task")}
          <select value={agent ? "agent" : purpose} disabled={pending} onChange={event => {
            const next = options.purposes.find(item => item === event.target.value)
            if (!next) return
            if (agent) return returnToQuestion(next)
            setIncludeHistory(false)
            update({ ...draft, purpose: next, route: undefined, depth: undefined })
          }}>
            {agent && <option value="agent">{t("agent")}</option>}
            {options.purposes.map(item => <option key={item} value={item}>{t(item)}</option>)}
          </select>
        </label>}
        <label className="grid gap-1">{t("model")}
          <select name="route" value={draft.route ?? ""} disabled={pending} onChange={event => {
            const route = event.target.value || undefined
            const target = available.find(item => item.id === (route ?? preset))
            setIncludeHistory(false)
            update({ ...draft, route, depth: target?.reasoning ? undefined : "auto" })
          }}>
            {!available.some(item => item.id === preset) && <option value="" disabled>{t("missingModel")}</option>}
            {available.map(item => <option key={item.id} value={item.id === preset ? "" : item.id}>
              {item.provider} · {item.model}{item.id === preset ? " · " + t("preset") : ""}
            </option>)}
          </select>
        </label>
        <label className="grid gap-1">{t("depth")}
          <select name="depth" value={depth} disabled={pending || !selected?.reasoning}
            onChange={event => update({ ...draft, depth: event.target.value as ReasoningDepth })}>
            {reasoningDepths.map(level => <option key={level} value={level}>
              {t(level)}{level === defaultDepth ? " · " + t("preset") : ""}
            </option>)}
          </select>
        </label>
        {(draft.route || draft.depth !== undefined) && <Button variant="ghost" type="button" size="sm" disabled={pending}
          onClick={() => {
            setIncludeHistory(false)
            setLast(undefined)
            update({ ...draft, route: undefined, depth: undefined })
          }}>{t("reset")}</Button>}
      </div>
      <div hidden={fixedScope || !!passages || multiple || (!expanded && !agent)}>
        <label className="grid gap-1"><span className={expanded ? undefined : "sr-only"}>{t("context")}</span>
          <select value={field === "clause" && !attachment ? "" : field} disabled={pending || omitted} onChange={event => {
            const next = event.target.value as ModelQuestion["field"]
            changeContext(next, next === "clause" && clause ? { items: [clause], revision } : undefined)
          }}>
            {field === "clause" && !attachment && <option value="" disabled>{t("context")}</option>}
            {options.fields.filter(item => item !== "history" && item !== "negotiation" && item !== "deal" && !(agent && item === "question")).map(item =>
              <option key={item} value={item} disabled={item === "clause" && !clause}>{t(item)}</option>)}
          </select>
        </label>
      </div>
      {canPick && !attachment &&
        <ChatQuotes editor={editor} document={document} revision={revision} saved={saved && !documentPending} destination={destination} target={quoteTarget} prompt={prompt}
          disabled={pending} quotes={passages} whole={whole} change={changeQuotes} browse={browse} />}
      {passages ? null : field !== "document" && options.fields.includes("clause") ?
        <ChatClauseContext model revision={revision} clause={clause} attachment={attachment} disabled={pending} canPin={!agent}
          browse={browse} documentPending={documentPending} latest={agent || wrongDestination || missingPermission ? undefined : document}
          change={value => {
            changeContext(value || agent ? "clause" : "question", value)
            prompt.current?.focus()
          }} /> :
        <p className="document-chat-speaker chat-model-scope">{attack ? challenge("scope") + " · " :
          (reviewing || (!expanded && !agent)) && t(field) + " · "}{t("revision", { revision })}</p>}
      {missingPermission && <Button type="button" variant="outline" size="sm" disabled={pending}
        onClick={() => changeQuotes(undefined)}>{chat("removeRestricted")}</Button>}
      {interruption && <>
        <p role="alert" className="identity-error">
          {interruption === "withheld" ? t("withheld") : interruption === "denied" ? t("attachmentDenied") : t("parkedSources")} {t("chooseSources")}
        </p>
        {!agent && !fixedScope && <Button type="button" variant="outline" size="sm" disabled={pending}
          className="h-auto min-h-8 whitespace-normal" onClick={() => {
            changeContext("question")
            prompt.current?.focus()
          }}>{t("withoutAttachments")}</Button>}
      </>}
      {waitingForSave && <p role="status">{chat("quoteUnsaved")}</p>}
      {wholeRestricted && <p role="alert" className="identity-error">
        {chat(passages ? "quotesRestricted" : attachment?.total === 1 ? "soleRestricted" : "wholeRestricted")}
      </p>}
      {wholeQuestion && documentPending && <p role="status">{t("documentPending")}</p>}
      {wholeQuestion && !documentPending && last?.result.status === "preview" && last.input.revision !== revision &&
        <p role="status">{t("documentChanged")}</p>}
      {wrongDestination && !missingPermission && <p role="alert" className="identity-error">{chat(passages ? "quoteDestination" : "destinationChanged")}</p>}
      {!wrongDestination && !missingPermission && needsChoice && agent &&
        <p role="alert" className="identity-error">{chat("outdatedClause", { revision })}</p>}
      {attack && <AttackFields attack={attack} clause={clause} pending={pending}
        update={value => { setLast(undefined); update({ ...draft, attack: value }) }} />}
      {passages && !missingPermission && <p className="document-chat-speaker">{chat(omitted ? "quoteNone" : "quoteScope")}</p>}
      {allowHistory && <label className="flex items-start gap-2">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={pending || omitted} checked={includeHistory} onChange={event => setIncludeHistory(event.target.checked)} />
        <span>{t("includeHistory")}{(expanded || includeHistory) && <small className="document-chat-speaker block">{t("historyHelp")}</small>}</span>
      </label>}
      <div className="chat-model-input">
        {question !== localDraft && localDraft.trim() && <Button variant="ghost" size="sm" type="button" disabled={pending}
          className="h-auto min-h-8 whitespace-normal" onClick={() => {
            setLast(undefined)
            update({ ...draft, question: localDraft })
            prompt.current?.focus()
          }}>
          <Copy data-icon="inline-start" aria-hidden="true" />{chat(replaceDraft ? "replaceDraft" : "copyDraft")}
        </Button>}
        <label className="grid min-w-0 gap-1">
          <span className={attack ? undefined : "sr-only"}>{t("prompt")}</span>
          <textarea ref={prompt} placeholder={attack ? challenge("scenario") : researching ? research("prompt") : agent ? t("agentPrompt") : resumed ? chat("followUp") : chat("modelExample")}
            aria-describedby={hint ? hintId : undefined}
            value={question} onChange={event => update({ ...draft, question: event.target.value })} disabled={pending}
            rows={reviewing ? 4 : 2} maxLength={6000} required />
        </label>
        {hint && <p id={hintId} role="status" className="document-chat-speaker">{hint}</p>}
        {researching && <>
          <label className="grid gap-1">{research("topic")}
            <select value={topic ?? ""} disabled={pending} onChange={event => update({ ...draft,
              research: (event.target.value as ResearchTopic) || "auto" })}>
              <option value="">{research(topic ? "suggest" : "choose")}</option>
              {(Object.keys(researchTopics) as ResearchTopic[]).map(item =>
                <option key={item} value={item}>{research(item)}</option>)}
            </select>
          </label>
          {choice === "auto" && topic && <p className="document-chat-speaker">{research("suggested")}</p>}
          <ResearchDisclosure topic={topic} assessment={assessment} />
        </>}
        <div className="chat-question-actions">
          {editor && contractHref && saved && !documentPending && !pending && !loadingCitation && canPick && destination &&
            (!source || source.destination === destination) &&
            <ChatReferencePicker model key={revision + ":" + selected?.id} editor={editor} draft={document} revision={revision}
              href={contractHref} prompt={prompt} loadRevision={loadRevision}
              attached={attachment} passages={passages} attach={addModelReference} />}
          {result?.status !== "preview" && <Button type="submit" size="default"
            aria-label={submitLabel} title={submitLabel}
            disabled={pending || loadingCitation || blocked || emptyHistory || !selected || (!selected.reasoning && depth !== "auto") || !question.trim()}>
            {submitLabel}
          </Button>}
        </div>
      </div>
    </form>
    {pending ? <p role="status">{t("working")}</p> : result?.status === "preview" ?
      <div ref={preview} data-review-preview={reviewing} data-attack-preview={attack ? true : undefined}
        className="grid min-w-0 gap-2 rounded-lg border border-border bg-muted p-3">
        <strong>{t("destination", { origin: result.origin })}</strong>
        <code>{result.model} · {t(result.depth)}</code>
        {agent && !researching && <p className="font-medium">{t("agentPreview")}</p>}
        <p>{t("volume", { bytes: result.bytes, charge: pounds(result.maxPence) })}</p>
        {input.attack && <>
          <AttackSummary attack={input.attack} focusLabel={input.attack.focus ? clause?.label : undefined} />
          <p>{challenge("preview")}</p>
        </>}
        {reviewing && result.clauseCount !== undefined && <p>{review("preview", { count: result.clauseCount, revision })}</p>}
        {result.research && <ResearchEvidence snapshot={result.research} online={canResearch} />}
        {input.clauses && <p>{chat("selectionCount", { count: input.clauses.length })}</p>}
        {result.wholeSelection && <p className="font-medium">{chat("wholeSelection")}</p>}
        {input.includeHistory && <p>{t("historyCount", { count: result.historyCount })}</p>}
        <p className="document-chat-speaker">{t("estimate", { rate: result.pencePerDollar })}</p>
        <p>{selected?.id.startsWith("compatible-") ? t("providerRetention", { days: selected.retentionDays }) : t("retentionHelp")}</p>
        <details>
          <summary className="cursor-pointer font-medium">{t("payload")}</summary>
          <div className="mt-2 grid max-h-64 gap-2 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2">
            <p>{result.instructions}</p><p>{result.input}</p>
          </div>
        </details>
        <Button type="button" disabled={loadingCitation} className="mt-1 h-auto min-h-9 min-w-0 whitespace-normal wrap-anywhere" onClick={() => void run(result.approval)}>
          {t("send", { provider: result.provider })}<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
        </Button>
      </div> : result && !emptyHistory && result.status !== "answered" && <p className="identity-error" role="alert">
        {attack && result.status === "invalidReview" ? challenge("invalid") :
          result.status === "expired" && input.quoteHead !== undefined ? chat("quoteExpired") :
          result.status === "expired" && wholeQuestion ? t("documentChanged") : t(result.status)}
      </p>}
  </div>
}
