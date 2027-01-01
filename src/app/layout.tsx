// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import { RecheckWorkspaceHistory } from "@/components/workspace-history"
import "./globals.css"
import "./scenario-library.css"
import "./company-experience.css"
import "./semantic-review.css"

export const metadata: Metadata = {
  title: { default: "Crossclause", template: "%s · Crossclause" },
  description: "Draft, review and manage contracts in a self-hosted workspace.",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [messages, locale] = await Promise.all([getMessages(), getLocale()])
  const { taskCentre, agentTask, reviewPlan, playbooks, agentEdits, agreementReview, authentication, brand, chatSources, clauseImpact, clauseLink, clauseProposal, clauseRationale, clientPreview, companyExperience, contractAttack, contractEditor, contractPicker, contractReferences, contractShare, contractTests, deal, dealRecheck, dealResolution, definitionDialog, documentChat, activity, modelChat, draftCheck, draftConflict, draftingDecisions, draftingQuestions, draftPages, editorActions, editorOverview, editorSwitcher, editorAppearance, editorFile, editorFootnote, editorInspector, editorSnapshot, editorStatus, editorTable, editorTabs, editorView, insertion, legalResearch, linkMap, marginWarnings, memoryDashboard, mergeClause, negotiation, organisationSwitch, outlineClause, palette, password, proposalImpact, questionCatalogue, quickSearch, removeClause, scenarioLibrary, semanticReview, simulation, smartMemory, splitClause, textVariables, wordingTrial } = messages
  return <html lang={locale}><body>
    <NextIntlClientProvider locale={locale}
      messages={{ taskCentre, agentTask, reviewPlan, playbooks, agentEdits, agreementReview, authentication, brand, chatSources, clauseImpact, clauseLink, clauseProposal, clauseRationale, clientPreview, companyExperience, contractAttack, contractEditor, contractPicker, contractReferences, contractShare, contractTests, deal, dealRecheck, dealResolution, definitionDialog, documentChat, activity, modelChat, draftCheck, draftConflict, draftingDecisions, draftingQuestions, draftPages, editorActions, editorOverview, editorSwitcher, editorAppearance, editorFile, editorFootnote, editorInspector, editorSnapshot, editorStatus, editorTable, editorTabs, editorView, insertion, legalResearch, linkMap, marginWarnings, memoryDashboard, mergeClause, negotiation, organisationSwitch, outlineClause, palette, password, proposalImpact, questionCatalogue, quickSearch, removeClause, scenarioLibrary, semanticReview, simulation, smartMemory, splitClause, textVariables, wordingTrial }}>
      <RecheckWorkspaceHistory />
      {children}
    </NextIntlClientProvider>
  </body></html>
}
