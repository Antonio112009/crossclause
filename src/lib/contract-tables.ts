// SPDX-License-Identifier: AGPL-3.0-only
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import type { Editor, JSONContent } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import { Selection } from "@tiptap/pm/state"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"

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

export function newContractTable(rows: number, columns: number, header: boolean, values: readonly (readonly string[])[] = []): JSONContent {
  return {
    type: "table",
    content: Array.from({ length: rows }, (_, row) => ({
      type: "tableRow",
      content: Array.from({ length: columns }, (_, column) => {
        const value = values[row]?.[column]
        return {
          type: row === 0 && header ? "tableHeader" : "tableCell",
          content: [{ type: "paragraph", ...(value && { content: [{ type: "text", text: value }] }) }],
        }
      }),
    })),
  }
}

export function insertContractTable(editor: Editor, position: number, table: JSONContent) {
  if (!editor.isEditable) return false
  const previous = editor.state.doc
  editor.chain().command(({ tr }) => { closeHistory(tr); return true })
    .insertContentAt(position, table, { updateSelection: false })
    .command(({ tr }) => {
      const caret = Selection.findFrom(tr.doc.resolve(position), 1, true)
      if (caret) tr.setSelection(caret)
      return true
    }).run()
  if (editor.state.doc.eq(previous)) return false
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}
