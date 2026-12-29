// SPDX-License-Identifier: AGPL-3.0-only
import { Node, type JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Draft, OrderedDraft } from "./contract.ts"

export const variableNameLimit = 72
export const variableValueLimit = 800

export type TextVariableSources = Partial<Record<"snapshotLabels" | "companyDetails" | "companyPaymentTerms" | "partyNames" | "transactionTerms" | "projectClientNames", string>>

export type TextVariable = { id: string; name: string; value: string }
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

function variableText(value: unknown, limit: number) {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text && text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : null
}

export function readTextVariableValue(value: unknown) {
  return variableText(value, variableValueLimit)
}

export function readTextVariable(attrs: Record<string, unknown> | null | undefined): TextVariable | null {
  const name = variableText(attrs?.name, variableNameLimit)
  const value = readTextVariableValue(attrs?.value)
  const id = attrs?.id
  return name && value && typeof id === "string" && idPattern.test(id) ? { id: id.toLowerCase(), name, value } : null
}

export function sameTextVariable(left: TextVariable, right: TextVariable | undefined) {
  return left.name === right?.name && left.value === right.value
}

function recordVariable(fields: Map<string, TextVariable>, attrs: Record<string, unknown> | undefined) {
  const field = readTextVariable(attrs)
  if (!field) throw Error("Invalid text variable")
  const previous = fields.get(field.id)
  if (previous && !sameTextVariable(field, previous)) throw Error("Conflicting text variable values")
  fields.set(field.id, field)
}

export function textVariables(document: ProseMirrorNode) {
  const fields = new Map<string, TextVariable>()
  document.descendants(node => {
    if (node.type.name === "textVariable") recordVariable(fields, node.attrs)
  })
  return fields
}

export function draftTextVariables(draft: OrderedDraft) {
  const fields = new Map<string, TextVariable>()
  function collect(node: JSONContent) {
    if (node.type === "textVariable") recordVariable(fields, node.attrs)
    else node.content?.forEach(collect)
  }
  draft.order.forEach(id => collect(draft.clauses[id]))
  return fields
}

export function pendingCopySubstitutions(draft: OrderedDraft, carried: readonly TextVariable[]) {
  if (!carried.length) return []
  const baseline = new Map(carried.map(field => [field.id, field.value]))
  return [...draftTextVariables(draft).values()].filter(field => baseline.get(field.id) === field.value)
}

export function applyVariableValues(draft: OrderedDraft, fields: ReadonlyMap<string, TextVariable>) {
  if (!fields.size) return draft
  function update(node: JSONContent): JSONContent {
    if (node.type === "textVariable") {
      const field = fields.get(node.attrs?.id)
      return field ? { ...node, attrs: field } : node
    }
    return node.content ? { ...node, content: node.content.map(update) } : node
  }
  return { order: draft.order, clauses: Object.fromEntries(draft.order.map(id => [id, update(draft.clauses[id])])) as Draft }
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
