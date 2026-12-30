// SPDX-License-Identifier: AGPL-3.0-only
export type LegalBookmark = {
  id: string
  url: string
  title: string
  note: string
  kind: "legislation" | "judgment"
}

export type LegalBookmarkAction =
  | { type: "list" }
  | { type: "add"; url: string; title: string; note: string }
  | { type: "remove"; id: string }

export type LegalBookmarkResult =
  | { status: "ok"; items: LegalBookmark[] }
  | { status: "invalid" | "duplicate" | "limit" | "unavailable" }

const controls = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u
const publisher = /^https:\/\/(?:(?:www\.)?legislation\.gov\.uk|caselaw\.nationalarchives\.gov\.uk)(?::443)?(?:[/?#]|$)/i

export function legalBookmarkInput(value: Extract<LegalBookmarkAction, { type: "add" }>) {
  const { url, title, note } = value
  if (typeof url !== "string" || url.length > 1000 || typeof title !== "string" || !title.trim() || title.length > 140 ||
      typeof note !== "string" || note.length > 400 || [url, title, note].some(text => controls.test(text))) return null
  const raw = url.trim()
  // Check the original authority and path before URL normalisation can discard credentials or dot segments.
  if (!publisher.test(raw) || /[\s\\]/u.test(raw)) return null
  try {
    const parsed = new URL(raw)
    const path = raw.slice("https://".length).split(/[?#]/, 1)[0]
    const decoded = decodeURIComponent(raw)
    if (controls.test(decoded) || decoded.includes("\\") ||
        [path, parsed.pathname].some(part => decodeURIComponent(part).includes("//"))) return null
    if (parsed.hostname === "legislation.gov.uk") parsed.hostname = "www.legislation.gov.uk"
    if (parsed.href.length > 1000) return null
    return { url: parsed.href, title: title.trim(), note: note.trim() }
  } catch {
    return null
  }
}
