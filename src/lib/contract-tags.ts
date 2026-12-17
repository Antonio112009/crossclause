// SPDX-License-Identifier: AGPL-3.0-only
export const contractTagLimit = 40

export function contractTagLabel(raw: unknown) {
  if (typeof raw !== "string" || /[\u0000-\u001f\u007f]/.test(raw)) return null
  const label = raw.trim().normalize("NFC")
  return label && label.length <= contractTagLimit ? label : null
}

export function contractTagFilter(tags: ReadonlyMap<string, readonly string[]>, raw: unknown) {
  const options = new Map<string, string>()
  for (const labels of tags.values()) {
    for (const label of labels) {
      const key = label.toLowerCase()
      const existing = options.get(key)
      if (existing === undefined || label < existing) options.set(key, label)
    }
  }
  const requested = contractTagLabel(raw)?.toLowerCase()
  const selected = requested && options.has(requested) ? requested : undefined
  const choices = [...options].sort((first, second) => first[1].localeCompare(second[1], "en-GB"))
  return {
    selected,
    choices,
    matches: (contractId: string) => !selected || Boolean(tags.get(contractId)?.some(label => label.toLowerCase() === selected)),
  }
}
