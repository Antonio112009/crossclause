// SPDX-License-Identifier: AGPL-3.0-only
import { cookies } from "next/headers"
import { getRequestConfig } from "next-intl/server"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { defaultInterfaceLocale, interfaceLanguageCookie, isInterfaceLocale } from "./locales"
import britishEnglish from "./messages/en-GB.json"
import russian from "./messages/ru.json"

const messages = { "en-GB": britishEnglish, ru: russian }

export default getRequestConfig(async () => {
  const identity = await pageIdentity()
  const session = identity?.session
  const preference = session && hasConfirmedFactor(session)
    ? (await cookies()).get(interfaceLanguageCookie(session.user.id))?.value
    : undefined
  const locale = isInterfaceLocale(preference) ? preference : defaultInterfaceLocale
  return { locale, messages: messages[locale], timeZone: "UTC" }
})
