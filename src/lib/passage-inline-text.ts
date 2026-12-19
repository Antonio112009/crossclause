// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import type { ClauseNumbering } from "./clause-hierarchy.ts"
import { isTarget, referenceText } from "./contract.ts"
import { readTextVariable } from "./text-variables.ts"

export function passageInlineText(node: JSONContent, order: ClauseNumbering) {
  const target = node.attrs?.target
  if (node.type === "reference" && isTarget(target)) return referenceText(target, order, node.attrs?.wording)
  if (node.type === "footnote") return ` [${node.attrs?.text ?? ""}]`
  if (node.type === "hardBreak") return "\n"
  if (node.type === "textVariable") return readTextVariable(node.attrs)?.value ?? ""
  return node.text ?? ""
}
