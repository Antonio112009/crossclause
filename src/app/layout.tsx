// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import "./globals.css"

export const metadata: Metadata = {
  title: "Services Agreement · Crossclause",
  description: "Crossclause contract editor prototype",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [{ clientPreview, insertion, organisationSwitch, outlineClause, palette, password }, locale] = await Promise.all([getMessages(), getLocale()])
  return <html lang={locale}><body>
    <NextIntlClientProvider locale={locale} messages={{ clientPreview, insertion, organisationSwitch, outlineClause, palette, password }}>{children}</NextIntlClientProvider>
  </body></html>
}
