// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ArrowUpRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { needsReview, reviewedWording, type IncomingReference, type OutgoingReference } from "@/lib/contract-references"

export type PassageMark = { onMouseEnter: () => void; onMouseLeave: () => void; onFocus: () => void; onBlur: () => void }

export function OutgoingContractReferences({ references, canConfirm, confirming, failed, confirm, mark }: {
  references: readonly { reference: OutgoingReference; wording: string }[]
  canConfirm: boolean
  confirming?: string
  failed?: string
  confirm: (reference: OutgoingReference & { available: true }, wording: string) => void
  mark: (id: string) => PassageMark
}) {
  const t = useTranslations("contractReferences")
  const typeText = useTranslations("clauseLink.relationships")
  if (!references.length) return null
  return <section className="contract-references" aria-label={t("outgoing")}>
    <h5>{t("outgoing")}</h5>
    {references.map(({ reference, wording }) => {
      if (!reference.available) return <div key={reference.id} className="reference-card" tabIndex={-1} data-contract-target={reference.id} {...mark(reference.id)}>
        <span className="reference-card-title">{wording}</span>
        <span className="reference-card-label">{t("inaccessible")}</span>
      </div>
      const { id, number, changes, confirmedNumber } = reference
      const review = needsReview(reference, wording)
      const next = reviewedWording(reference, wording)
      return <div key={id} className="contract-reference-entry" data-review={review || undefined}>
        <a className="reference-card" href={reference.href} data-contract-target={id} {...mark(id)}>
          <span className="reference-card-label">{t("location", { contract: reference.contract, project: reference.project })}</span>
          <span className="reference-card-title">
            {number === null ? t("removedClause") : t("clauseLabel", { number })} · {reference.title}
            <ArrowUpRight size={16} aria-hidden="true" />
          </span>
          {reference.relationship !== "cross-reference" && <span className="reference-card-label">{typeText(reference.relationship)}</span>}
        </a>
        {review && <div className="contract-reference-review">
          <strong>{t("review")}</strong>
          <ul>
            {changes.map(change => <li key={change}>{change === "number"
              ? t("changes.number", { number: number ?? "", previous: confirmedNumber ?? "" }) : t(`changes.${change}`)}</li>)}
            {!changes.length && <li>{t("changes.stale")}</li>}
          </ul>
          {next !== wording && <p><del>{wording}</del> → <ins>{next}</ins></p>}
          {canConfirm && number !== null && <Button size="sm" variant="outline" disabled={confirming !== undefined}
            onClick={() => confirm(reference, next)}>
            {confirming === id ? t("confirming") : t(next === wording ? "confirmUnchanged" : "confirm")}
          </Button>}
          {failed === id && <p role="alert" className="identity-error">{t("confirmFailed")}</p>}
        </div>}
      </div>
    })}
  </section>
}

export function IncomingContractReferences({ references, heading, mark, newTab }: {
  references: readonly IncomingReference[]; heading: string; mark?: PassageMark; newTab?: boolean
}) {
  const t = useTranslations("contractReferences")
  const typeText = useTranslations("clauseLink.relationships")
  if (!references.length) return null
  return <section className="contract-references" aria-label={heading}>
    <h5>{heading}</h5>
    <ul>
      {references.map(reference => <li key={reference.id + reference.source}>
        <a className="reference-card" href={reference.href} data-contract-source={reference.source} {...mark}
          {...(newTab && { target: "_blank", rel: "noopener" })}>
          <span className="reference-card-label">{t("location", { contract: reference.contract, project: reference.project })}</span>
          <span className="reference-card-title">{t("clauseLabel", { number: reference.number })} · {reference.title}
            <ArrowUpRight size={16} aria-hidden="true" /></span>
          <span className="reference-card-label">{reference.relationship === "cross-reference"
            ? reference.wording : typeText(reference.relationship) + " · " + reference.wording}</span>
        </a>
      </li>)}
    </ul>
  </section>
}
