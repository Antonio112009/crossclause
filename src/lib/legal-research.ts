// SPDX-License-Identifier: AGPL-3.0-only
export const researchTopics = {
  negligence: { act: "1977/50", sections: [2, 11], query: '"Unfair Contract Terms Act" negligence' },
  liability: { act: "1977/50", sections: [3, 11], query: '"Unfair Contract Terms Act"' },
  payment: { act: "1998/20", sections: [1, 8], query: '"Late Payment of Commercial Debts"' },
  services: { act: "1982/29", sections: [13, 14], query: '"Supply of Goods and Services Act"' },
  goods: { act: "1979/54", sections: [13, 14], query: '"Sale of Goods Act"' },
  thirdParty: { act: "1999/31", sections: [1, 2], query: '"Contracts (Rights of Third Parties) Act"' },
} as const

export type ResearchTopic = keyof typeof researchTopics

export function suggestTopic(text: string): ResearchTopic | undefined {
  if (/negligen|personal injury|небреж|вред здоров|халат/iu.test(text)) return "negligence"
  if (/third[ -]part|треть(их|и|им|е)\s+лиц/iu.test(text)) return "thirdParty"
  if (/late pay|overdue|interest on|invoice|payment|оплат|плат[её]ж|просроч|процент/iu.test(text)) return "payment"
  if (/liabilit|limitation|indemni|exclusion|ucta|\bcap\b|ответствен|убыт|возмещ/iu.test(text)) return "liability"
  if (/goods|товар/iu.test(text)) return "goods"
  if (/services?|reasonable care|услуг/iu.test(text)) return "services"
}

export type Statute = { id: string; title: string; url: string; text: string; modified: string; outstanding: boolean }
export type CaseLead = { title: string; url: string; citation: string; date: string }
export type ResearchSnapshot = {
  topic: ResearchTopic
  assessment: string
  retrieved: string
  statutes: Statute[]
  cases: CaseLead[] | null
}
export type LegalResearch = ResearchSnapshot & { sources: string[] }
