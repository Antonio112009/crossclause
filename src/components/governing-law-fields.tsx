// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId } from "react"
import { governingLawNameLimit, governingLaws } from "@/lib/governing-law"

const defaultLabels = { law: "Governing law", later: "Choose later", other: "Other legal system", custom: "Name of legal system" }

export function GoverningLawFields({ value, customName, onChange, onCustomChange, labels = defaultLabels }: {
  labels?: typeof defaultLabels
  value: string
  customName: string
  onChange: (value: string) => void
  onCustomChange: (value: string) => void
}) {
  const field = useId()
  return <>
    <div className="identity-input">
      <label htmlFor={field + "-law"}>{labels.law}</label>
      <select id={field + "-law"} name="governingLaw" value={value} onChange={event => onChange(event.target.value)}>
        <option value="">{labels.later}</option>
        {Object.entries(governingLaws).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        <option value="other">{labels.other}</option>
      </select>
    </div>
    {value === "other" && <div className="identity-input">
      <label htmlFor={field + "-custom"}>{labels.custom}</label>
      <input id={field + "-custom"} name="customLaw" value={customName} onChange={event => onCustomChange(event.target.value)}
        required maxLength={governingLawNameLimit} />
    </div>}
  </>
}
