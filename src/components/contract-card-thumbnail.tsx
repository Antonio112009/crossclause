// SPDX-License-Identifier: AGPL-3.0-only
export function ContractCardThumbnail({ title, excerpt }: { title: string; excerpt: string | null }) {
  return <span className="contract-card-thumbnail" aria-hidden="true">
    <span className="contract-card-sheet">
      <strong>{title}</strong>
      {excerpt && <span>{excerpt}</span>}
    </span>
  </span>
}
