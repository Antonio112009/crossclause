// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId, ClientBlock, ClientDraft, ClientInline } from "./contract.ts"

import { letterheadBodySize, letterheadPaper, letterheadPrintMarginFontSize, letterheadPrintMarginWidths, letterheadTypefaces, letterheadWatermarkColour, letterheadWatermarks, plainLetterhead, resolveLetterheadLogoAlignment, type LetterheadStyle } from "./letterheads.ts"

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
  if (block.kind === "page-break") return `<div class="client-page-break" aria-hidden="true"><span>Page break</span></div>`
  if (block.kind === "table") {
    const rows = block.rows.map((row, index) => {
      const cells = row.map(cell => {
        const name = cell.header ? "th" : "td"
        const attrs = cell.header && index === 0 ? ' scope="col"' : ""
        return "<" + name + attrs + ">" + cell.paragraphs.map(paragraph => printBlock(paragraph, footnotes)).join("") + "</" + name + ">"
      })
      return "<tr>" + cells.join("") + "</tr>"
    })
    const header = block.rows[0]?.every(cell => cell.header) ? "<thead>" + rows.shift() + "</thead>" : ""
    return "<table>" + header + "<tbody>" + rows.join("") + "</tbody></table>"
  }
  const items = block.items.map(item => `<li>${item.map(child => printBlock(child, footnotes)).join("")}</li>`).join("")
  return block.kind === "bulletList" ? `<ul>${items}</ul>` : `<ol start="${block.start}" type="${block.type}">${items}</ol>`
}

function cssString(value: string) {
  return '"' + value.replace(/["\\<>&]/g, character => "\\" + character.charCodeAt(0).toString(16) + " ") + '"'
}

function printStyle(style: LetterheadStyle) {
  const { width, height } = letterheadPaper[style.paper]
  const margin = style.margin + "mm"
  const font = letterheadTypefaces[style.typeface].css
  const available = letterheadPrintMarginWidths(style)
  const footer = style.footer
    ? `@bottom-left { content: ${cssString(style.footer)}; width: ${available.footer}mm; overflow-wrap: anywhere; font: ${letterheadPrintMarginFontSize}pt ${font}; }`
    : ""
  const runningHeader = style.runningHeader
    ? `@top-left { content: ${cssString(style.runningHeader)}; width: ${available.runningHeader}mm; overflow-wrap: anywhere; color: ${style.colour}; font: ${letterheadPrintMarginFontSize}pt ${font}; }`
    : ""
  return `
  @page { size: ${width}mm ${height}mm; margin: ${margin}; @bottom-right { content: counter(page) " / " counter(pages); font: 9pt system-ui; } ${footer} ${runningHeader} }
  ${runningHeader ? "@page :first { @top-left { content: none; } }" : ""}
  * { box-sizing: border-box; }
  html { background: #e9eef4; color: #141414; }
  body { margin: 0; font: ${style.bodyFontSize ?? letterheadBodySize.default}pt/1.55 ${font}; overflow-wrap: anywhere; }
  main { inline-size: min(100%, ${width}mm); min-block-size: ${height - 7}mm; margin-inline: auto; padding: ${margin}; background: white; }
  main:has(.client-watermark) { isolation: isolate; }
  .client-watermark { position: fixed; inset: 0; z-index: -1; display: grid; place-items: center; margin: 0; pointer-events: none; }
  .client-watermark span { color: ${letterheadWatermarkColour}; font: bold clamp(18pt, 7vw, 46pt)/1 system-ui; text-transform: uppercase; }
  header { border-block-end: 1px solid #aeb8c5; padding-block-end: 14pt; margin-block-end: 15pt; break-inside: avoid; }
  header p { margin: 0; }
  .client-cover { text-align: center; padding-block-start: 40mm; }
  @media screen {
    .client-cover { min-block-size: max(210px, min(${height - style.margin * 2}mm, 115vw)); }
  }
  .client-logo { display: block; inline-size: auto; block-size: auto; max-inline-size: min(100%, 42mm); max-block-size: 18mm; margin-block-end: 8pt; object-fit: contain; }
  .client-logo[data-alignment="centre"] { margin-inline: auto; }
  .client-logo[data-alignment="right"] { margin-inline: auto 0; }
  .letterhead-line { color: ${style.colour}; font-weight: bold; margin-block-end: 8pt; }
  h1, h2, h3, h4, h5, h6 { color: ${style.colour}; }
  h1 { font-size: 30pt; line-height: 1.16; margin: 6pt 0; }
  h2, h3, h4, h5, h6 { font-size: 13pt; margin-block: 14pt 4pt; break-after: avoid; }
  p { margin-block: 0 7pt; orphans: 3; widows: 3; }
  ul, ol { padding-inline-start: 18pt; }
  ${style.listIndent ? `section[id^="clause-"] :is(ul, ol) { padding-inline-start: ${style.listIndent}pt; }` : ""}
  table { border-collapse: collapse; table-layout: fixed; inline-size: 100%; margin-block: 8pt 12pt; }
  th, td { border: 1px solid #aeb8c5; padding: 5pt 7pt; vertical-align: top; }
  th { text-align: start; font-weight: bold; }
  th p:last-child, td p:last-child { margin-block-end: 0; }
  a { color: inherit; text-decoration: none; }
  a:focus-visible { text-decoration: underline; }
  .client-contents { padding-block-end: 10pt; border-block-end: 1px solid #aeb8c5; }
  .client-contents ul { list-style: none; margin-block: 4pt 0; padding: 0; }
  .client-contents li { margin-block: 3pt; break-inside: avoid; }
  .client-contents a:hover { text-decoration: underline; }
  .footnotes { margin-block-start: 20pt; border-block-start: 1px solid #aeb8c5; font-size: ${style.footnoteFontSize ?? 10}pt; }
  .footnotes ol { padding-inline-start: 18pt; }
  .client-page-break { border-block-start: 1px dashed #aeb8c5; margin-block: 14pt; color: #52637b; font-size: 9pt; }
  .footnotes li { white-space: pre-wrap; break-inside: avoid; }
  .client-footer-line { border-block-start: 1px solid #aeb8c5; margin-block-start: 15pt; padding-block-start: 6pt; font-size: 9pt; }
  @media screen and (max-width: 700px) { main { padding: clamp(18px, 5vw, ${margin}); min-block-size: auto; } }
  @media print {
    html { background: white; }
    main { inline-size: auto; min-block-size: auto; margin: 0; padding: 0; }
    .client-watermark span { font-size: 46pt; }
    .client-cover { break-after: page; border: 0; margin: 0; padding-block-end: 0; }
    .client-page-break { border: 0; margin: 0; break-after: page; }
    .client-page-break span, .client-footer-line { display: none; }
  }
`
}

export function renderPrintDocument(draft: ClientDraft, style: Readonly<LetterheadStyle> = plainLetterhead, logoSrc?: string) {
  const footnotes: string[] = []
  const clauses = draft.clauses.map(clause => {
    const body = clause.blocks.map(block => printBlock(block, footnotes)).join("")
    const heading = `h${Math.min(2 + (clause.depth ?? 0), 6)}`
    return `<section id="${escapeHtml(printClauseAnchor(clause.id))}"><${heading}>${escapeHtml(clause.heading)}</${heading}>${body}</section>`
  }).join("\n")
  const contents = style.contents && draft.clauses.length ? `<nav class="client-contents" aria-labelledby="contents-title">
<h2 id="contents-title">Contents</h2><ul>${draft.clauses.map(clause =>
    `<li${clause.depth ? ` style="margin-inline-start:${Math.min(clause.depth, 6) * 8}pt"` : ""}><a href="#${escapeHtml(printClauseAnchor(clause.id))}">${escapeHtml(clause.heading)}</a></li>`).join("")}</ul></nav>` : ""
  const notes = footnotes.map((text, index) => `<li id="footnote-${index + 1}">${escapeHtml(text)}</li>`).join("\n")
  const parties = [draft.supplier, draft.client].filter(Boolean).map(escapeHtml).join(" and ")
  const title = escapeHtml(draft.title)
  const watermark = style.watermark ? letterheadWatermarks[style.watermark] : ""
  return `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>${printStyle(style)}</style></head>
<body><main data-print-document>
${watermark ? `<p class="client-watermark"><span>${escapeHtml(watermark)}</span></p>` : ""}
<header${style.cover ? ' class="client-cover"' : ""}>${logoSrc ? `<img class="client-logo" data-alignment="${resolveLetterheadLogoAlignment(style)}" src="${escapeHtml(logoSrc)}" alt="Company logo">` : ""}${style.heading ? `<p class="letterhead-line">${escapeHtml(style.heading)}</p>` : ""}<p>Draft</p><h1>${title}</h1>${parties ? `<p>${parties}</p>` : ""}</header>
${contents}
${clauses}
${notes ? `<section class="footnotes" aria-labelledby="footnotes-title"><h2 id="footnotes-title">Footnotes</h2><ol>${notes}</ol></section>` : ""}
${style.footer ? `<footer class="client-footer-line">${escapeHtml(style.footer)}</footer>` : ""}
</main></body></html>`
}
