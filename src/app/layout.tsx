// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import { RecheckWorkspaceHistory } from "@/components/workspace-history"
import "./globals.css"
import "./surfaces.css"
import "./desk.css"
import "./library.css"

export const metadata: Metadata = {
  title: { default: "Crossclause", template: "%s · Crossclause" },
  description: "Draft, review and manage contracts in a self-hosted workspace.",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [messages, locale] = await Promise.all([getMessages(), getLocale()])
  const { clientPreview, documentChat, draftCheck, draftPages, draftingDecisions, editorAppearance, editorInspector, folderMove, insertion, organisationSwitch, outlineClause, palette, password, textVariables } = messages
  return <html lang={locale}><body>
    <NextIntlClientProvider locale={locale}
      messages={{ clientPreview, documentChat, draftCheck, draftPages, draftingDecisions, editorAppearance, editorInspector, folderMove, insertion, organisationSwitch, outlineClause, palette, password, textVariables }}>
      <RecheckWorkspaceHistory />
      {children}
    </NextIntlClientProvider>
  </body></html>
}
