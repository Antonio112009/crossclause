// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"

export function ContractTagFilter({ action, choices, selected, context, children }: {
  action: string
  choices: [string, string][]
  selected: string | undefined
  context?: { name: "folder" | "view"; value: string }
  children?: ReactNode
}) {
  const t = useTranslations("project")
  if (!choices.length && !children) return null
  return <form className="identity-form contract-tag-filter" action={action} method="get">
    {context && <input type="hidden" name={context.name} value={context.value} />}
    {children}
    {choices.length > 0 && <div className="identity-input">
      <label htmlFor="contract-tag-filter">{t("tag")}</label>
      <select id="contract-tag-filter" name="tag" defaultValue={selected ?? ""}>
        <option value="">{t("allTags")}</option>
        {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>}
    <Button variant="outline" type="submit">{t(children ? "applyFilters" : "applyTag")}</Button>
  </form>
}
