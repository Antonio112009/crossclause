// SPDX-License-Identifier: AGPL-3.0-only
import { readBriefTextOptions, type BriefTextOption, type BriefTextOptionsContext } from "../brief-text-options"

const terms = ["paymentBasis", "paymentCurrency", "commercialDates"] as const
export type TransactionTermOption = BriefTextOption<typeof terms[number]>

export async function GET(_request: Request, context: BriefTextOptionsContext) {
  return readBriefTextOptions(context, terms)
}
