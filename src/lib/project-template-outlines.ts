// SPDX-License-Identifier: AGPL-3.0-only
import { clauseTitleLimit } from "./contract.ts"
import { draftingBriefFields, type DraftingBriefField } from "./drafting-brief.ts"

export const projectTemplateNameLimit = 120
export const projectTemplatePurposeLimit = 500
export const projectTemplateHeadingLimit = 40
export const projectTemplateOutlineLimit = projectTemplateHeadingLimit * (clauseTitleLimit + projectTemplateHeadingLimit)

export type ProjectTemplateHeadings = { headings: string[]; headingDepths?: number[] | null }
export type ProjectTemplateOutline = ProjectTemplateHeadings & { name: string; purpose: string; requiredFields: DraftingBriefField[] }

function validHeadingDepths(depths: readonly number[], count: number) {
  return depths.length === count && depths.every((depth, index) =>
    Number.isInteger(depth) && depth >= 0 && depth <= (index === 0 ? 0 : depths[index - 1] + 1))
}

export function projectTemplateOutlineText({ headings, headingDepths }: ProjectTemplateHeadings, selected?: readonly number[]) {
  const ancestry: number[] = []
  return headings.flatMap((heading, index) => {
    const depth = headingDepths?.[index] ?? 0
    const included = !selected || selected.includes(index)
    const ancestors = depth ? ancestry[depth - 1] : 0
    ancestry[depth] = ancestors + Number(included)
    return included ? ["  ".repeat(ancestors) + heading] : []
  }).join("\n")
}

export function projectTemplateHeadingRows({ headings, headingDepths }: ProjectTemplateHeadings) {
  const numbers: number[] = []
  return headings.map((heading, index) => {
    const depth = headingDepths?.[index] ?? 0
    numbers[depth] = (numbers[depth] ?? 0) + 1
    numbers.length = depth + 1
    return { heading, depth, number: numbers.join(".") }
  })
}

export function validateProjectTemplateOutline(input: Omit<ProjectTemplateOutline, "requiredFields"> & { requiredFields?: DraftingBriefField[] }) {
  if (input.headingDepths != null && !validHeadingDepths(input.headingDepths, input.headings.length)) return null
  return parseProjectTemplateOutline(input.name, input.purpose, projectTemplateOutlineText(input), input.requiredFields)
}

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
  const lines = outline.split("\n").filter(line => line.trim())
  const headings = lines.map(line => line.trim())
  const margins = lines.map(line => /^ */.exec(line)![0].length)
  const headingDepths = margins.map(margin => margin <= 1 ? 0 : margin / 2)
  if (!name || name.length > projectTemplateNameLimit || /[\0\r\n]/.test(name) ||
    purpose.length > projectTemplatePurposeLimit || purpose.includes("\0") ||
    !headings.length || headings.length > projectTemplateHeadingLimit ||
    headings.some(heading => heading.length > clauseTitleLimit || /[\0\r]/.test(heading)) ||
    !validHeadingDepths(headingDepths, headings.length)) return null
  return { name, purpose, headings, requiredFields, ...(headingDepths.some(depth => depth > 0) && { headingDepths }) }
}
