// SPDX-License-Identifier: AGPL-3.0-only
export const interfaceLocales = {
  "en-GB": "English (UK)",
  ru: "Русский",
} as const

export type InterfaceLocale = keyof typeof interfaceLocales

export const defaultInterfaceLocale: InterfaceLocale = "en-GB"

export function isInterfaceLocale(value: unknown): value is InterfaceLocale {
  return typeof value === "string" && Object.hasOwn(interfaceLocales, value)
}

export function interfaceLanguageCookie(actorId: string) {
  return "crossclause_language_" + actorId.toLowerCase()
}
