// SPDX-License-Identifier: AGPL-3.0-only
// Offsets below are relative to the first paragraph of the fixture clause.
export function selectWords(editor, clause, start, length) {
  return editor.evaluate((root, { clause, start, length }) => {
    let from
    root.editor.state.doc.forEach((node, offset) => {
      if (node.attrs.id === clause) from = offset + 2 + start
    })
    if (from === undefined) throw Error("Missing fixture clause")
    root.editor.chain().focus().setTextSelection({ from, to: from + length }).run()
    // Tiptap queues focus on the next frame. Finish that command before a
    // subsequent keystroke can move focus to a chat input or open a picker.
    return new Promise(resolve => requestAnimationFrame(() => resolve()))
  }, { clause, start, length })
}
