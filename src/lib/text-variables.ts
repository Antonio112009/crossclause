// SPDX-License-Identifier: AGPL-3.0-only
import { Node } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"

export const variableNameLimit = 72
export const variableValueLimit = 300

export type TextVariable = { id: string; name: string; value: string }
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

function variableText(value: unknown, limit: number) {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text && text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : null
}

export function readTextVariable(attrs: Record<string, unknown> | null | undefined): TextVariable | null {
  const name = variableText(attrs?.name, variableNameLimit)
  const value = variableText(attrs?.value, variableValueLimit)
  const id = attrs?.id
  return name && value && typeof id === "string" && idPattern.test(id) ? { id: id.toLowerCase(), name, value } : null
}

export function textVariables(document: ProseMirrorNode) {
  const fields = new Map<string, TextVariable>()
  document.descendants(node => {
    if (node.type.name !== "textVariable") return
    const field = readTextVariable(node.attrs)
    if (!field) throw Error("Invalid text variable")
    const previous = fields.get(field.id)
    if (previous && (previous.name !== field.name || previous.value !== field.value)) throw Error("Conflicting text variable values")
    fields.set(field.id, field)
  })
  return fields
}

export const TextVariable = Node.create({
  name: "textVariable",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ id: { default: null }, name: { default: null }, value: { default: null } }),
  renderHTML: ({ node }) => {
    const field = readTextVariable(node.attrs)
    return ["span", {
      class: "contract-text-variable",
      "data-text-variable": field?.id,
      title: field?.name,
      contenteditable: "false",
    }, field?.value ?? ""]
  },
})
