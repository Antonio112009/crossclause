// SPDX-License-Identifier: AGPL-3.0-only
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import type { JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Selection } from "@tiptap/pm/state"

export const contractTableRows = 100
export const contractTableColumns = 12

export const contractTableExtensions = [
  Table.extend({ group: "contractTable" }).configure({ renderWrapper: true }),
  TableRow,
  TableHeader.extend({ content: "paragraph+" }),
  TableCell.extend({ content: "paragraph+" }),
]

export function validContractTables(document: ProseMirrorNode) {
  let valid = true
  document.descendants(node => {
    if (!valid || node.type.name !== "table") return valid
    const columns = node.firstChild?.childCount ?? 0
    valid = node.childCount >= 1 && node.childCount <= contractTableRows && columns >= 1 && columns <= contractTableColumns
    node.forEach(row => {
      if (row.childCount !== columns) valid = false
      row.forEach(cell => {
        if (cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1 || cell.attrs.colwidth !== null) valid = false
      })
    })
    return false
  })
  return valid
}

export function newContractTable(rows: number, columns: number, header: boolean): JSONContent {
  return {
    type: "table",
    content: Array.from({ length: rows }, (_, row) => ({
      type: "tableRow",
      content: Array.from({ length: columns }, () => ({
        type: row === 0 && header ? "tableHeader" : "tableCell",
        content: [{ type: "paragraph" }],
      })),
    })),
  }
}

export function tableInsertionPoint(selection: Selection) {
  const { $from, empty } = selection
  return empty && $from.depth >= 2 && $from.parent.type.name === "paragraph" &&
    $from.node(-1).type.name === "clause" ? $from.after() : undefined
}
