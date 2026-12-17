// SPDX-License-Identifier: AGPL-3.0-only
export function ContractTagLabels({ id, labels }: { id: string; labels: string[] | undefined }) {
  if (!labels?.length) return null
  return <span id={id} className="contract-tag-labels">
    {labels.map(label => <span key={label} className="contract-tag-label">{label}</span>)}
  </span>
}
