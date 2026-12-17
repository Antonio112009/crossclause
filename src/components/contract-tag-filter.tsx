// SPDX-License-Identifier: AGPL-3.0-only
import { Button } from "@/components/ui/button"

export function ContractTagFilter({ action, choices, selected, context }: {
  action: string
  choices: [string, string][]
  selected: string | undefined
  context?: { name: "folder" | "view"; value: string }
}) {
  if (!choices.length) return null
  return <form className="identity-form contract-tag-filter" action={action} method="get">
    {context && <input type="hidden" name={context.name} value={context.value} />}
    <div className="identity-input">
      <label htmlFor="contract-tag-filter">Tag</label>
      <select id="contract-tag-filter" name="tag" defaultValue={selected ?? ""}>
        <option value="">All tags</option>
        {choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <Button variant="outline" type="submit">Apply tag filter</Button>
  </form>
}
