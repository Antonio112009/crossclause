// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId } from "react"
import { useTranslations } from "next-intl"
import { ArrowLeftRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { attackProfiles, roleLimit, validAttackRoles, type AttackProfile, type AttackSetup, type Dispute } from "@/lib/contract-attack"

export function AttackFields({ attack, clause, pending, update }: {
  attack: AttackSetup
  clause?: { id: string; label: string }
  pending: boolean
  update: (value: AttackSetup) => void
}) {
  const t = useTranslations("contractAttack")
  const id = useId()
  const valid = validAttackRoles(attack.protectedParty, attack.opponent)
  const changed = attack.focus && attack.focus !== clause?.id
  return <fieldset disabled={pending} className="grid min-w-0 grid-cols-1 gap-2">
    <legend className="sr-only">{t("action")}</legend>
    <div className="grid min-w-0 gap-1">
      <label className="grid min-w-0 gap-1">{t("profile")}
        <select autoFocus value={attack.profile} aria-describedby={id + "-strategy"}
          onChange={event => update({ ...attack, profile: event.target.value as AttackProfile })}>
          {attackProfiles.map(profile => <option key={profile} value={profile}>{t(`profiles.${profile}.name`)}</option>)}
        </select>
      </label>
      <p id={id + "-strategy"} aria-live="polite" className="document-chat-speaker">{t(`profiles.${attack.profile}.strategy`)}</p>
    </div>
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1">
      <label className="grid min-w-0 gap-1">{t("protectedParty")}
        <input required maxLength={roleLimit} value={attack.protectedParty} autoComplete="off"
          aria-invalid={!valid} aria-describedby={!valid ? id + "-roles" : undefined}
          onChange={event => update({ ...attack, protectedParty: event.target.value })} />
      </label>
      <Button size="icon" type="button" variant="ghost" aria-label={t("swap")} title={t("swap")}
        onClick={() => update({ ...attack, protectedParty: attack.opponent, opponent: attack.protectedParty })}>
        <ArrowLeftRight aria-hidden="true" />
      </Button>
      <label className="grid min-w-0 gap-1">{t("opponent")}
        <input required maxLength={roleLimit} value={attack.opponent} autoComplete="off"
          aria-invalid={!valid} aria-describedby={!valid ? id + "-roles" : undefined}
          onChange={event => update({ ...attack, opponent: event.target.value })} />
      </label>
    </div>
    {!valid && <p id={id + "-roles"} role="alert" className="text-xs">{t("roleError", { count: roleLimit })}</p>}
    <div className="grid gap-1">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={Boolean(attack.focus)}
          aria-describedby={id + "-focus"} disabled={!clause && !attack.focus}
          onChange={event => update({ ...attack, focus: event.target.checked ? clause?.id : undefined })} />
        {t("focus")}
      </label>
      <p id={id + "-focus"} className="document-chat-speaker" role="status">
        {changed ? t("focusChanged") : attack.focus ? clause?.label : t("whole")}
      </p>
    </div>
  </fieldset>
}

export function AttackSummary({ attack, focusLabel }: { attack: AttackSetup; focusLabel?: string }) {
  const t = useTranslations("contractAttack")
  return <div className="grid min-w-0 gap-0.5">
    <strong>{t(`profiles.${attack.profile}.name`)}</strong>
    <p>{t("protectedParty")} · <bdi data-protected-party>{attack.protectedParty}</bdi></p>
    <p>{t("opponent")} · <bdi data-opponent>{attack.opponent}</bdi></p>
    <p className="document-chat-speaker">{focusLabel
      ? <>{t("focusLabel")} · <bdi data-focus-label>{focusLabel}</bdi></> : t("whole")}</p>
  </div>
}

export function DisputeExchange({ attack, dispute, risk, question }: {
  attack: AttackSetup
  dispute: Dispute
  risk: string
  question: string
}) {
  const t = useTranslations("contractAttack")
  const { protectedParty, opponent } = attack
  const values = { ...dispute, risk, question }
  function row(key: keyof typeof values, role?: string) {
    return <div data-exchange={key}>
      <dt>{t(`exchange.${key}`)}{role && <> · <bdi>{role}</bdi></>}</dt>
      <dd data-dispute={key} dir="auto">{values[key]}</dd>
    </div>
  }
  return <>
    <dl className="dispute-context">
      {row("event")}
      {row("assumption")}
      {row("objective", opponent)}
    </dl>
    <dl className="dispute-arguments">
      {row("claim", opponent)}
      {row("defence", protectedParty)}
      {row("reply", opponent)}
    </dl>
    <dl className="dispute-context">
      {row("missingEvidence")}
      {row("risk", protectedParty)}
      {row("counterRisk", opponent)}
      {row("question")}
      {row("compromise")}
      {row("tradeOff", protectedParty)}
    </dl>
    <h5 className="border-t border-border pt-2 font-semibold">{t("evidence")}</h5>
  </>
}
