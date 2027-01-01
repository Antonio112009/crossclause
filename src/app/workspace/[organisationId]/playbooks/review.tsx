// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react"
import { ArrowLeft, ArrowUpRight, CheckCheck, Pencil, SquarePen } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { PlaybookFindings } from "@/components/playbook-findings"
import { PlaybookRepair } from "@/components/playbook-repair"
import { Button, buttonVariants } from "@/components/ui/button"
import type { AgreementReview, PlaybookCheck } from "@/lib/playbook-dashboard"

function LocalFindings({ check, browse }: { check: PlaybookCheck; browse: (number: string) => void }) {
  const t = useTranslations("playbooks")
  const ai = useTranslations("playbooks.ai")
  if (!check.local?.length) return null
  return <section className="pd-box" data-pa-local="">
    <h3>{t("localRules", { revision: check.revision })}</h3>
    <small>{t("limits")}</small>
    {check.local.map(({ rule, matches }, i) => <article className="pi-finding" key={i}>
      <strong><bdi>{rule.name}</bdi> · {t("severity." + rule.severity)}</strong>
      <p>{t(rule.mode === "required" ? "expected" : "avoid", { phrase: rule.phrase })}</p>
      {!matches.length ? <small>{t("missing")}</small> : matches.map(number =>
        <Button key={number} variant="link" size="xs" onClick={() => browse(number)}>{ai("clause", { number })}</Button>)}
    </article>)}
  </section>
}

export function AgreementPanel({ organisationId, actorId, detail, close, check, href }: {
  organisationId: string; actorId: string; detail: AgreementReview; close: () => void; check: () => void; href: string
}) {
  const t = useTranslations("playbooks.dashboard")
  const plan = useTranslations("reviewPlan")
  const role = useTranslations("contractAttack")
  const fmt = useFormatter()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const { record: { latest, previous, pending }, agreement, book, repair, links } = detail
  const { projectId, contractId, revision } = agreement
  const [mode, setMode] = useState<"generate" | "pending">()
  const [chosen, setChosen] = useState(() => latest?.findings.filter(row => row.verdict !== "supported").map(row => row.criterion) ?? [])
  const current = latest?.revision === revision
  const criteria = book.criteria ?? [book.goal]
  const canOffer = repair && current && !pending && latest.findings.some(row => row.verdict !== "supported")
  const source = (rev: number) => (number: string) => {
    const link = links[rev + "/" + number]
    if (link) window.open(link, "_blank", "noopener,noreferrer")
  }

  if (mode && repair) {
    const saved = mode === "pending" ? pending : undefined
    const request = saved?.request ?? { ...repair, revision, locale, playbook: { id: book.id, version: book.version } }
    return <div className="pd-review">
      <div className="pd-hint">{agreement.project} · {agreement.title}</div>
      <div className="pd-surface pd-repair">
        <PlaybookRepair item={book} before={current ? latest.findings : []} selected={saved?.request.criteria ?? chosen}
          existing={saved?.proposal} request={{ ...request, action: "assess" }}
          access={{ actorId, target: { organisationId, projectId, contractId }, revision, saved: true }}
          close={close} />
      </div>
    </div>
  }

  return <section className="pd-stack pd-review">
    <div className="pd-line pd-between">
      <Button variant="ghost" data-pd-back="" onClick={close}><ArrowLeft data-icon="inline-start" />{t("back")}</Button>
      <a className={buttonVariants({ variant: "outline" })} href={href} target="_blank" rel="noopener noreferrer">
        {t("open")}<ArrowUpRight data-icon="inline-end" />
      </a>
    </div>
    <header>
      <h1>{agreement.title}</h1>
      <p className="pd-hint">{agreement.project} · {plan("rev", { revision })}</p>
    </header>
    <div className="pd-surface pd-pad pd-stack">
      <div className="pd-line pd-between">
        <div>
          <h2>{book.name} · v{book.version}</h2>
          <small>{plan("role")} · {role(book.role)}</small>
        </div>
        {agreement.canCheck && <Button variant="outline" onClick={check}>
          <CheckCheck data-icon="inline-start" />{t("preview")}
        </Button>}
      </div>
      {pending && <div className="pd-line pd-between pd-box">
        <strong>{t("pendingUntil", { time: fmt.dateTime(new Date(pending.expires), { timeStyle: "medium" }) })}</strong>
        <Button onClick={() => setMode("pending")} data-pd-pending="">
          <SquarePen data-icon="inline-start" />{t("resume")}
        </Button>
      </div>}
      {!latest ? <>
        <p>{t(agreement.canCheck ? "never" : "noPermission")}</p>
        <ol>{criteria.map((text, i) => <li key={i} dir="auto">{text}</li>)}</ol>
      </> : <>
        <div className="pd-hint">{plan("rev", { revision: latest.revision })} · {fmt.dateTime(new Date(latest.at),
          { dateStyle: "medium", timeStyle: "short" })} UTC · {fmt.number(latest.pence / 100, { style: "currency", currency: "GBP" })}</div>
        {!current && <p className="pd-caution">{t("outdated")}</p>}
        {previous && <details className="pb-library">
          <summary>{t("baseline", { revision: previous.revision })}</summary>
          <LocalFindings check={previous} browse={source(previous.revision)} />
          <PlaybookFindings criteria={criteria} findings={previous.findings} browse={source(previous.revision)} />
        </details>}
        <div className="pb-library" data-pd-findings="">
          <LocalFindings check={latest} browse={source(latest.revision)} />
          <PlaybookFindings criteria={criteria} findings={latest.findings} before={previous?.findings}
            browse={source(latest.revision)} selection={canOffer ? {
              chosen, toggle: index => setChosen(values => values.includes(index)
                ? values.filter(value => value !== index) : [...values, index]),
            } : undefined} />
        </div>
        {canOffer && <Button disabled={!chosen.length} onClick={() => setMode("generate")} data-pd-repair="">
          <Pencil data-icon="inline-start" />{t("prepare", { count: chosen.length })}
        </Button>}
      </>}
    </div>
  </section>
}
