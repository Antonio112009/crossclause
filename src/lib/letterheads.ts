// SPDX-License-Identifier: AGPL-3.0-only
import { validLogoSha256 } from "./letterhead-logo.ts"

export const letterheadNameLimit = 120
export const letterheadHeadingLimit = 120
export const letterheadMarginLineLimit = 64
export const letterheadPrintMarginFontSize = 8
export const letterheadBodySize = { min: 10, max: 14, default: 11.5, step: 0.5 } as const
export const letterheadListIndent = { choices: [12, 18, 24], default: 18 } as const
export const letterheadFootnoteSizes = [8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12] as const

export const letterheadPaper = {
  a4: { label: "A4", width: 210, height: 297 },
  letter: { label: "US Letter", width: 215.9, height: 279.4 },
} as const

export const letterheadTypefaces = {
  serif: { label: "Serif", word: "Georgia", css: 'Georgia, "Liberation Serif", serif' },
  sans: { label: "Sans-serif", word: "Arial", css: 'Arial, "Liberation Sans", sans-serif' },
} as const

export const letterheadWatermarks = { none: "", draft: "Draft", confidential: "Confidential" } as const
export const letterheadWatermarkColour = "#87919f"
export type LetterheadWatermark = keyof typeof letterheadWatermarks

export const letterheadLogoAlignments = ["automatic", "left", "centre", "right"] as const
export type LetterheadLogoAlignment = typeof letterheadLogoAlignments[number]

export type LetterheadStyle = {
  paper: keyof typeof letterheadPaper
  margin: number
  typeface: keyof typeof letterheadTypefaces
  colour: string
  heading: string
  cover?: boolean
  contents?: boolean
  footer?: string
  runningHeader?: string
  watermark?: LetterheadWatermark
  logoSha256?: string
  logoAlignment?: LetterheadLogoAlignment
  bodyFontSize?: number
  listIndent?: number
  footnoteFontSize?: number
}

export function letterheadPrintMarginWidths({ paper, margin }: Pick<LetterheadStyle, "paper" | "margin">) {
  const runningHeader = letterheadPaper[paper].width - 2 * margin
  return { runningHeader, footer: runningHeader - 25 }
}

export function resolveLetterheadLogoAlignment(style: LetterheadStyle) {
  if (style.logoAlignment && style.logoAlignment !== "automatic") return style.logoAlignment
  return style.cover ? "centre" : "left"
}

export const plainLetterhead: Readonly<LetterheadStyle> = {
  paper: "a4", margin: 22, typeface: "serif", colour: "#141414", heading: "",
}

export type LetterheadDetails = LetterheadStyle & { name: string }

export type RevisionLetterhead = LetterheadDetails & { id: string; version: number }

export function readRevisionLetterhead(input: RevisionLetterhead | null): RevisionLetterhead | null {
  if (input === null) return null
  const parsed = parseLetterhead(input)
  if (!parsed || typeof input.id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(input.id) ||
    !Number.isInteger(input.version) || input.version < 1 || input.version > 2_147_483_647) {
    throw Error("Invalid saved letterhead")
  }
  return { ...parsed, id: input.id, version: input.version }
}

function singleLine(value: unknown, limit: number) {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/u.test(value)) return null
  const trimmed = value.trim()
  return trimmed.length <= limit ? trimmed : null
}

function marginLine(value: unknown) {
  const line = singleLine(value === undefined ? "" : value, letterheadMarginLineLimit)
  return line === null || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(line) ? null : line
}

function darkInk(colour: string) {
  if (colour.length !== 7 || !/^#[a-f0-9]{6}$/i.test(colour)) return false
  const channels = [1, 3, 5].map(start => parseInt(colour.slice(start, start + 2), 16) / 255)
  const [red, green, blue] = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) >= 4.5
}

function points(input: unknown) {
  return typeof input === "string" && /^\d{1,2}(?:\.\d+)?$/.test(input) ? Number(input) : input
}

export function parseLetterheadBodySize(input: unknown = letterheadBodySize.default) {
  const size = points(input)
  if (typeof size !== "number" || size < letterheadBodySize.min || size > letterheadBodySize.max ||
    !Number.isInteger(size / letterheadBodySize.step)) return null
  return size
}

export function parseLetterhead(input: Record<keyof Omit<LetterheadDetails, "cover" | "contents" | "footer" | "runningHeader" | "watermark" | "logoSha256" | "logoAlignment" | "bodyFontSize" | "listIndent" | "footnoteFontSize">, unknown> & {
  cover?: unknown; contents?: unknown; footer?: unknown; runningHeader?: unknown; watermark?: unknown; logoSha256?: unknown; logoAlignment?: unknown; bodyFontSize?: unknown;
  listIndent?: unknown; footnoteFontSize?: unknown
}): LetterheadDetails | null {
  const name = singleLine(input.name, letterheadNameLimit)
  const heading = singleLine(input.heading, letterheadHeadingLimit)
  const footer = marginLine(input.footer)
  const runningHeader = marginLine(input.runningHeader)
  const { paper, typeface, colour, cover, contents } = input
  const watermark = input.watermark === undefined ? "none" : input.watermark
  if (watermark !== "none" && watermark !== "draft" && watermark !== "confidential") return null
  const logoSha256 = input.logoSha256 ?? undefined
  if (logoSha256 !== undefined && !validLogoSha256(logoSha256)) return null
  const requestedAlignment = input.logoAlignment === undefined ? "automatic" : input.logoAlignment
  const logoAlignment = letterheadLogoAlignments.find(alignment => alignment === requestedAlignment)
  if (logoAlignment === undefined) return null
  const bodyFontSize = parseLetterheadBodySize(input.bodyFontSize)
  const indent = points(input.listIndent ?? letterheadListIndent.default)
  const listIndent = letterheadListIndent.choices.find(value => value === indent)
  const configuredFootnote = input.footnoteFontSize != null && input.footnoteFontSize !== ""
  const footnoteSize = points(input.footnoteFontSize)
  const footnoteFontSize = letterheadFootnoteSizes.find(value => value === footnoteSize)
  if (bodyFontSize === null || listIndent === undefined || (configuredFootnote && footnoteFontSize === undefined)) return null
  const margin = typeof input.margin === "string" && /^\d{2}$/.test(input.margin) ? Number(input.margin) : input.margin
  if (!name || heading === null || footer === null || runningHeader === null || (paper !== "a4" && paper !== "letter") || (typeface !== "serif" && typeface !== "sans") ||
    typeof margin !== "number" || !Number.isInteger(margin) || margin < 15 || margin > 35 ||
    typeof colour !== "string" || !darkInk(colour) || (cover !== undefined && typeof cover !== "boolean") ||
    (contents !== undefined && typeof contents !== "boolean")) return null
  return { name, paper, margin, typeface, colour: colour.toLowerCase(), heading,
    ...(cover && { cover }), ...(contents && { contents }), ...(footer && { footer }), ...(runningHeader && { runningHeader }), ...(watermark !== "none" && { watermark }), ...(logoSha256 && { logoSha256 }),
    ...(logoAlignment !== "automatic" && { logoAlignment }),
    ...(bodyFontSize !== letterheadBodySize.default && { bodyFontSize }),
    ...(listIndent !== letterheadListIndent.default && { listIndent }),
    ...(footnoteFontSize !== undefined && { footnoteFontSize }) }
}
