// SPDX-License-Identifier: AGPL-3.0-only
export const governingLaws = {
  EW: "England and Wales",
  SC: "Scotland",
  NI: "Northern Ireland",
} as const

type PresetLaw = keyof typeof governingLaws
export type GoverningLaw = { code: PresetLaw; customName: null } | { code: "other"; customName: string }
export const governingLawNameLimit = 120

export function parseGoverningLaw(code: unknown, customName: unknown): GoverningLaw | null | undefined {
  if (code === null || code === "") return null
  if (typeof code !== "string") return undefined
  if (Object.hasOwn(governingLaws, code)) return { code: code as PresetLaw, customName: null }
  if (code !== "other" || typeof customName !== "string") return undefined
  const name = customName.trim()
  if (!name || name.length > governingLawNameLimit || /[\0\r\n]/.test(name)) return undefined
  return { code: "other", customName: name }
}

export function governingLawName(law: GoverningLaw | null) {
  if (!law) return null
  return law.code === "other" ? law.customName : governingLaws[law.code]
}
