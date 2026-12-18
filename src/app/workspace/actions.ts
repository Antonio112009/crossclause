// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { cookies, headers } from "next/headers"
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { pageIdentity, accountIdentity } from "@/app/_identity"
import { interfaceLanguageCookie, isInterfaceLocale } from "@/i18n/locales"
import { hasConfirmedFactor } from "@/server/auth"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { createOrganisation, listOrganisations, organisationName, organisationNameLimit, validUuid } from "@/server/organisations"

export async function addOrganisation(requestId: string, _previous: string | null, form: FormData) {
  const [t, preference] = await Promise.all([getTranslations("home"), getTranslations("language")])
  if (!validUuid(requestId)) return preference("unverified")
  const identity = await accountIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) {
    return preference("unverified")
  }
  const name = organisationName(form.get("name"))
  if (!name) return t("invalidName", { count: organisationNameLimit })

  const organisation = await createOrganisation(identity.runtime.applicationPool, {
    organisationId: requestId, actorId: identity.actor.id,
  }, name, identity.factorConfirmed).catch(() => null)
  if (!organisation) return t("createFailed")
  redirect(`/workspace/${organisation.id}`)
}

export async function saveInterfaceLanguage(_previous: string | null, form: FormData) {
  const identity = await accountIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) {
    return (await getTranslations("language"))("unverified")
  }
  const locale = form.get("locale")
  if (!isInterfaceLocale(locale)) return (await getTranslations("language"))("invalid")
  const jar = await cookies()
  jar.set(interfaceLanguageCookie(identity.actor.id), locale, {
    httpOnly: true, sameSite: "lax", secure: identity.runtime.origin.startsWith("https:"),
    path: "/", maxAge: 60 * 60 * 24 * 365,
  })
  return null
}

export async function listSwitchableOrganisations() {
  const identity = await pageIdentity()
  const session = identity?.session
  if (!identity || !session || !permitsAccountSession(session) || (await headers()).get("origin") !== identity.runtime.origin) return null
  return listOrganisations(identity.runtime.applicationPool, session.user.id, hasConfirmedFactor(session))
    .then(items => items.map(({ id, name }) => ({ id, name }))).catch(() => null)
}
