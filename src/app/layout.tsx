// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import { RecheckWorkspaceHistory } from "@/components/workspace-history"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Crossclause", template: "%s · Crossclause" },
  description: "Draft, review and manage contracts in a self-hosted workspace.",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [messages, locale] = await Promise.all([getMessages(), getLocale()])
  const { authentication, clauseProposal, clauseRationale, clientPreview, documentChat, draftCheck, draftConflict, draftPages, draftingDecisions, editorAppearance, editorFile, editorInspector, editorStatus, editorView, insertion, marginWarnings, organisationSwitch, outlineClause, palette, password, splitClause, textVariables } = messages
  return <html lang={locale}><body>
    <NextIntlClientProvider locale={locale}
      messages={{ authentication, clauseProposal, clauseRationale, clientPreview, documentChat, draftCheck, draftConflict, draftPages, draftingDecisions, editorAppearance, editorFile, editorInspector, editorStatus, editorView, insertion, marginWarnings, organisationSwitch, outlineClause, palette, password, splitClause, textVariables }}>
      <RecheckWorkspaceHistory />
      {children}
    </NextIntlClientProvider>
  </body></html>
}
