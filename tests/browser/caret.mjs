// SPDX-License-Identifier: AGPL-3.0-only
/** Puts the caret after the last character of a paragraph, whatever the width of the page and the platform's End key. */
export async function placeCaretAtEnd(paragraph) {
  await paragraph.evaluate(node => {
    const { editor } = node.closest(".tiptap")
    editor.commands.focus()
    editor.commands.setTextSelection(editor.view.posAtDOM(node, node.childNodes.length))
  })
}
