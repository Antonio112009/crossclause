// SPDX-License-Identifier: AGPL-3.0-only
import type { LetterheadStyle } from "../lib/letterheads.ts"
import type { ClientDraft } from "../lib/contract.ts"
import { renderPrintDocument } from "../lib/print-document.ts"

export const printDocumentHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
}

export function printDocumentResponse(draft: ClientDraft, letterhead?: LetterheadStyle, logoSrc?: string) {
  return new Response(renderPrintDocument(draft, letterhead, logoSrc), {
    headers: { ...printDocumentHeaders, "Content-Type": "text/html; charset=utf-8" },
  })
}
