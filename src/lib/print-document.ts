// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId, ClientBlock, ClientDraft, ClientInline } from "./contract.ts"

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as const
const marks = { bold: "strong", italic: "em", strike: "s", underline: "u", code: "code" } as const

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, char => entities[char as keyof typeof entities])
}

export function printClauseAnchor(id: ClauseId) {
  return "clause-" + id
}

function printInline(inline: ClientInline, footnotes: string[]) {
  switch (inline.kind) {
    case "text":
      return inline.marks.reduce((content, mark) => `<${marks[mark]}>${content}</${marks[mark]}>`, escapeHtml(inline.text))
    case "break":
      return "<br>"
    case "reference": {
      const label = escapeHtml(inline.label)
      return inline.target ? `<a href="#${escapeHtml(printClauseAnchor(inline.target))}">${label}</a>` : `<em>${label}</em>`
    }
    case "footnote": {
      const number = footnotes.push(inline.text)
      return `<sup><a id="footnote-marker-${number}" href="#footnote-${number}" aria-label="Footnote ${number}">${number}</a></sup>`
    }
  }
}

function printBlock(block: ClientBlock, footnotes: string[]): string {
  if (block.kind === "paragraph") {
    return `<p>${block.content.map(inline => printInline(inline, footnotes)).join("") || "<br>"}</p>`
  }
  const items = block.items.map(item => `<li>${item.map(child => printBlock(child, footnotes)).join("")}</li>`).join("")
  return block.kind === "bulletList" ? `<ul>${items}</ul>` : `<ol start="${block.start}" type="${block.type}">${items}</ol>`
}

const printStyle = `
  @page { size: A4; margin: 22mm; @bottom-right { content: counter(page) " / " counter(pages); font: 9pt system-ui; } }
  * { box-sizing: border-box; }
  html { background: #e9eef4; color: #141414; }
  body { margin: 0; font: 11.5pt/1.55 Georgia, "Liberation Serif", serif; overflow-wrap: anywhere; }
  main { inline-size: min(100%, 210mm); min-block-size: 290mm; margin-inline: auto; padding: 22mm; background: white; }
  header { border-block-end: 1px solid #aeb8c5; padding-block-end: 14pt; margin-block-end: 15pt; break-inside: avoid; }
  header p { margin: 0; }
  h1 { font-size: 30pt; line-height: 1.16; margin: 6pt 0; }
  h2 { font-size: 13pt; margin-block: 14pt 4pt; break-after: avoid; }
  p { margin-block: 0 7pt; orphans: 3; widows: 3; }
  ul, ol { padding-inline-start: 18pt; }
  a { color: inherit; text-decoration: none; }
  a:focus-visible { text-decoration: underline; }
  .footnotes { margin-block-start: 20pt; border-block-start: 1px solid #aeb8c5; font-size: 10pt; }
  .footnotes ol { padding-inline-start: 18pt; }
  .footnotes li { white-space: pre-wrap; break-inside: avoid; }
  @media screen and (max-width: 700px) { main { padding: clamp(18px, 5vw, 22mm); min-block-size: auto; } }
  @media print { html { background: white; } main { inline-size: auto; min-block-size: auto; margin: 0; padding: 0; } }
`

export function renderPrintDocument(draft: ClientDraft) {
  const footnotes: string[] = []
  const clauses = draft.clauses.map(clause => {
    const body = clause.blocks.map(block => printBlock(block, footnotes)).join("")
    return `<section id="${escapeHtml(printClauseAnchor(clause.id))}"><h2>${escapeHtml(clause.heading)}</h2>${body}</section>`
  }).join("\n")
  const notes = footnotes.map((text, index) => `<li id="footnote-${index + 1}">${escapeHtml(text)}</li>`).join("\n")
  const parties = [draft.supplier, draft.client].filter(Boolean).map(escapeHtml).join(" and ")
  const title = escapeHtml(draft.title)
  return `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>${printStyle}</style></head>
<body><main data-print-document>
<header><p>Draft</p><h1>${title}</h1>${parties ? `<p>${parties}</p>` : ""}</header>
${clauses}
${notes ? `<section class="footnotes" aria-labelledby="footnotes-title"><h2 id="footnotes-title">Footnotes</h2><ol>${notes}</ol></section>` : ""}
</main></body></html>`
}
