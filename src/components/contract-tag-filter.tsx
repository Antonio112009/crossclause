// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

export function ContractTagFilter({ action, compactQuery, choices, selected, context, children, labels = { tag: "Tag", all: "All tags", apply: "Apply tag filter" } }: {
  action: string
  compactQuery?: boolean
  choices: [string, string][]
  selected: string | undefined
  labels?: { tag: string; all: string; apply: string }
  context?: { name: "folder" | "view"; value: string }
  children?: ReactNode
}) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const node = form.current
    if (!node || !compactQuery) return
    function omitEmptyFilters({ formData }: FormDataEvent) {
      for (const key of ["review", "type", "party"]) {
        if (formData.get(key) === "") formData.delete(key)
      }
    }
    node.addEventListener("formdata", omitEmptyFilters)
    return () => node.removeEventListener("formdata", omitEmptyFilters)
  }, [compactQuery])
  if (!choices.length && !children) return null
  return <form ref={form} className="identity-form contract-tag-filter" action={action} method="get">
    {context && <input type="hidden" name={context.name} value={context.value} />}
    {children}
    {choices.length > 0 && <div className="identity-input">
      <label htmlFor="contract-tag-filter">{labels.tag}</label>
      <select id="contract-tag-filter" name="tag" defaultValue={selected ?? ""}>
        <option value="">{labels.all}</option>
        {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>}
    <Button variant="outline" type="submit">{labels.apply}</Button>
  </form>
}
