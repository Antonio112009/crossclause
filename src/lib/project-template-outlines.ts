// SPDX-License-Identifier: AGPL-3.0-only
import { clauseTitleLimit } from "./contract.ts"
import { draftingBriefFields, type DraftingBriefField } from "./drafting-brief.ts"

export const projectTemplateNameLimit = 120
export const projectTemplatePurposeLimit = 500
export const projectTemplateHeadingLimit = 40
export const projectTemplateOutlineLimit = projectTemplateHeadingLimit * (clauseTitleLimit + 1)

export type ProjectTemplateOutline = { name: string; purpose: string; headings: string[]; requiredFields: DraftingBriefField[] }

export function parseProjectTemplateOutline(nameInput: unknown, purposeInput: unknown, outlineInput: unknown,
  fieldInput: unknown = []): ProjectTemplateOutline | null {
  if (typeof nameInput !== "string" || typeof purposeInput !== "string" || typeof outlineInput !== "string" ||
    !Array.isArray(fieldInput) || fieldInput.length > draftingBriefFields.length) return null
  const requested = new Set(fieldInput)
  const requiredFields = draftingBriefFields.map(field => field.name).filter(name => requested.has(name))
  if (requiredFields.length !== requested.size) return null
  const outline = outlineInput.replace(/\r\n/g, "\n")
  if (outline.length > projectTemplateOutlineLimit) return null
  const name = nameInput.trim()
  const purpose = purposeInput.trim()
  const headings = outline.split("\n").map(line => line.trim()).filter(Boolean)
  if (!name || name.length > projectTemplateNameLimit || /[\0\r\n]/.test(name) ||
    purpose.length > projectTemplatePurposeLimit || purpose.includes("\0") ||
    !headings.length || headings.length > projectTemplateHeadingLimit ||
    headings.some(heading => heading.length > clauseTitleLimit || /[\0\r]/.test(heading))) return null
  return { name, purpose, headings, requiredFields }
}
