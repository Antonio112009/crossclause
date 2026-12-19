// SPDX-License-Identifier: AGPL-3.0-only
import { clauseTitleLimit, type ClauseId } from "./contract.ts"
import { draftingBriefFields, draftingContextFields, parseDraftingBrief, type DraftingBrief, type DraftingBriefField } from "./drafting-brief.ts"

export const projectTemplateNameLimit = 120
export const projectTemplatePurposeLimit = 500
export const projectTemplateHeadingLimit = 40
export const projectTemplateClauseTextLimit = 2_000
export const projectTemplateWordingLimit = 20_000
export const projectTemplateOutlineLimit = projectTemplateHeadingLimit * (clauseTitleLimit + projectTemplateHeadingLimit)

export type ProjectTemplateDraftingField = Extract<typeof draftingContextFields[number]["name"], "transactionType" | "ourRole">
export const projectTemplateDraftingFields = draftingContextFields.filter(
  (field): field is Extract<typeof draftingContextFields[number], { name: ProjectTemplateDraftingField }> =>
    field.name === "transactionType" || field.name === "ourRole",
)
type ProjectTemplateDraftingDefaults = Pick<DraftingBrief, ProjectTemplateDraftingField>

export type ProjectTemplateHeadings = { headings: string[]; headingDepths?: number[] | null }
export type ProjectTemplateOutline = ProjectTemplateHeadings & {
  name: string; purpose: string; requiredFields: DraftingBriefField[]; requiredSections?: number[]
  draftingDefaults?: ProjectTemplateDraftingDefaults
  clauseTexts?: string[]
}
export type RequiredProjectOutline = {
  name: string; version: number; sections: { clause: ClauseId; heading: string; number: string }[]
}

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
  return parseProjectTemplateOutline(input.name, input.purpose, projectTemplateOutlineText(input),
    input.requiredFields, input.requiredSections, input.draftingDefaults, input.clauseTexts)
}

export function parseProjectTemplateHeadings(input: unknown): ProjectTemplateHeadings | null {
  if (typeof input !== "string") return null
  const outline = input.replace(/\r\n/g, "\n")
  if (outline.length > projectTemplateOutlineLimit) return null
  const lines = outline.split("\n").filter(line => line.trim())
  const headings = lines.map(line => line.trim())
  const margins = lines.map(line => /^ */.exec(line)![0].length)
  const headingDepths = margins.map(margin => margin <= 1 ? 0 : margin / 2)
  if (!headings.length || headings.length > projectTemplateHeadingLimit ||
    headings.some(heading => heading.length > clauseTitleLimit || /[\0\r]/.test(heading)) ||
    !validHeadingDepths(headingDepths, headings.length)) return null
  return { headings, ...(headingDepths.some(depth => depth > 0) && { headingDepths }) }
}

function requiredPositions(input: unknown, count: number) {
  if (!Array.isArray(input) || input.length > projectTemplateHeadingLimit) return null
  const selected: number[] = []
  for (const value of input) {
    const position = typeof value === "string" && /^[1-9]\d?$/.test(value) ? Number(value) : value
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > count) return null
    selected.push(position)
  }
  return [...new Set(selected)].sort((left, right) => left - right)
}

function parseClauseTexts(input: unknown, count: number) {
  if (!Array.isArray(input) || (input.length !== 0 && input.length !== count)) return null
  const texts: string[] = []
  let length = 0
  for (const raw of input) {
    if (typeof raw !== "string" || raw.includes("\0")) return null
    const text = raw.replace(/\r\n?/g, "\n").trim()
    length += text.length
    if (text.length > projectTemplateClauseTextLimit || length > projectTemplateWordingLimit) return null
    texts.push(text)
  }
  return texts.some(Boolean) ? texts : []
}

export function parseProjectTemplateOutline(nameInput: unknown, purposeInput: unknown, outlineInput: unknown,
  fieldInput: unknown = [], sectionInput: unknown = [], defaultsInput: unknown = {}, wordingInput: unknown = []): ProjectTemplateOutline | null {
  if (typeof nameInput !== "string" || typeof purposeInput !== "string" ||
    !Array.isArray(fieldInput) || fieldInput.length > draftingBriefFields.length) return null
  const name = nameInput.trim()
  const purpose = purposeInput.trim()
  if (!name || name.length > projectTemplateNameLimit || /[\0\r\n]/.test(name) ||
    purpose.length > projectTemplatePurposeLimit || purpose.includes("\0")) return null
  const requested = new Set(fieldInput)
  const requiredFields = draftingBriefFields.map(field => field.name).filter(name => requested.has(name))
  const outline = parseProjectTemplateHeadings(outlineInput)
  if (!outline || requiredFields.length !== requested.size) return null
  const requiredSections = requiredPositions(sectionInput, outline.headings.length)
  if (!requiredSections || !defaultsInput || typeof defaultsInput !== "object" ||
    Object.keys(defaultsInput).some(key => !projectTemplateDraftingFields.some(({ name }) => name === key))) return null
  const draftingDefaults = parseDraftingBrief(defaultsInput)
  const clauseTexts = parseClauseTexts(wordingInput, outline.headings.length)
  if (!draftingDefaults || !clauseTexts) return null
  return { ...outline, name, purpose, requiredFields, ...(clauseTexts.length > 0 && { clauseTexts }), ...(requiredSections.length > 0 && { requiredSections }),
    ...(Object.keys(draftingDefaults).length > 0 && { draftingDefaults }) }
}

export function parseProjectTemplateOutlineForm(form: FormData) {
  const defaults = Object.fromEntries(projectTemplateDraftingFields.map(({ name }) => [name, form.get(name) ?? undefined]))
  return parseProjectTemplateOutline(form.get("name"), form.get("purpose"), form.get("headings"),
    form.getAll("requiredField"), form.getAll("requiredSection"), defaults, form.getAll("clauseText"))
}

export function pinRequiredOutline(template: ProjectTemplateOutline & { version: number }, order: readonly ClauseId[]): RequiredProjectOutline | null {
  if (!template.requiredSections?.length) return null
  const rows = projectTemplateHeadingRows(template)
  const sections = template.requiredSections.map(position => {
    const { heading, number } = rows[position - 1]
    return { clause: order[position - 1], heading, number }
  })
  return { name: template.name, version: template.version, sections }
}
