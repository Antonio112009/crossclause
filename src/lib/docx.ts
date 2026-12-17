// SPDX-License-Identifier: AGPL-3.0-only
import {
  AlignmentType, Bookmark, Document, Footer, FootnoteReferenceRun, HeadingLevel, InternalHyperlink, LevelFormat, LevelSuffix, PageNumber, Packer, Paragraph, TextRun,
  type NumberingDefinition, type ParagraphChild,
} from "docx"
import type { ClauseId, ClientBlock, ClientDraft, ClientInline } from "./contract"

function bookmarkName(id: ClauseId) {
  // Word bookmark names have a 40-character limit. Added clause IDs carry a UUID.
  return "cc_" + (id.startsWith("clause-") ? id.slice(7).replaceAll("-", "") : id)
}

function writeInline(inline: ClientInline, footnotes: Paragraph[][]): ParagraphChild {
  switch (inline.kind) {
    case "break":
      return new TextRun({ break: 1 })
    case "footnote": {
      const entries = inline.text.split(/\r?\n/).map(line => new Paragraph({
        children: [new TextRun({ text: line, size: 19 })],
      }))
      return new FootnoteReferenceRun(footnotes.push(entries))
    }
    case "reference":
      return inline.target
        ? new InternalHyperlink({
          anchor: bookmarkName(inline.target),
          children: [new TextRun({ text: inline.label, style: "Hyperlink" })],
        })
        : new TextRun({ text: inline.label, italics: true })
    case "text":
      return new TextRun({
        text: inline.text,
        bold: inline.marks.includes("bold"),
        italics: inline.marks.includes("italic"),
        strike: inline.marks.includes("strike"),
        underline: inline.marks.includes("underline") ? {} : undefined,
        font: inline.marks.includes("code") ? "Courier New" : undefined,
      })
  }
}

// A4 and 22 mm margins match the prototype's print stylesheet.
const margins = { top: 1247, bottom: 1247, left: 1247, right: 1247 }
const bodyFont = { font: "Georgia", size: 23, color: "141414", language: { value: "en-GB" } }

const listFormats = {
  "1": LevelFormat.DECIMAL, a: LevelFormat.LOWER_LETTER, A: LevelFormat.UPPER_LETTER,
  i: LevelFormat.LOWER_ROMAN, I: LevelFormat.UPPER_ROMAN,
} as const

export function writeDraftDocx(draft: ClientDraft): Promise<Blob> {
  const title = new Paragraph({
    heading: HeadingLevel.TITLE,
    children: [new TextRun({ text: draft.title, size: 50, color: "141414" })],
  })
  const parties = [draft.supplier, draft.client].filter(Boolean).join(" and ")
  const footnotes: Paragraph[][] = []
  let listId = 0

  function writeText(content: ClientInline[], depth: number, reference?: NumberingDefinition) {
    return new Paragraph({
      children: content.map(inline => writeInline(inline, footnotes)), widowControl: true,
      numbering: reference && { reference, level: depth },
      indent: !reference && depth > 0 ? { left: depth * 360 } : undefined,
    })
  }

  function writeBlock(block: ClientBlock, depth = 0): Paragraph[] {
    if (block.kind === "paragraph") return [writeText(block.content, depth)]
    const ordered = block.kind === "orderedList"
    const reference: NumberingDefinition = {
      reference: `contract-list-${++listId}`,
      levels: [{
        level: depth,
        format: ordered ? listFormats[block.type] : LevelFormat.BULLET,
        text: ordered ? `%${depth + 1}.` : "•",
        start: ordered ? block.start : 1,
        suffix: LevelSuffix.SPACE,
        style: { paragraph: { indent: { left: (depth + 1) * 360, hanging: 210 } } },
      }],
    }
    return block.items.flatMap(([first, ...rest]) => {
      if (first?.kind !== "paragraph") throw Error("A contract list item needs an opening paragraph")
      return [writeText(first.content, depth, reference), ...rest.flatMap(child => writeBlock(child, depth + 1))]
    })
  }

  const content = draft.clauses.flatMap(clause => [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new Bookmark({
        id: bookmarkName(clause.id),
        children: [new TextRun({ text: clause.heading, bold: true, size: 26, color: "141414" })],
      })],
    }),
    ...clause.blocks.flatMap(block => writeBlock(block)),
  ])

  const document = new Document({
    title: draft.title,
    creator: "Crossclause",
    footnotes: footnotes.length ? Object.fromEntries(footnotes.map((children, index) => [index + 1, { children }])) : undefined,
    styles: { default: {
      document: { run: bodyFont, paragraph: { spacing: { after: 120, line: 335 } } },
      title: { run: bodyFont, paragraph: { keepNext: true, spacing: { after: 160 } } },
      heading1: { run: bodyFont, paragraph: { keepNext: true, spacing: { before: 240, after: 80 } } },
    } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: margins } },
      footers: { default: new Footer({ children: [new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ size: 18, children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })],
      })] }) },
      children: [
        new Paragraph({ keepNext: true, children: [new TextRun({ text: "Draft", bold: true, size: 20 })] }),
        title,
        ...(parties ? [new Paragraph({ text: parties })] : []),
        ...content,
      ],
    }],
  })
  return Packer.toBlob(document)
}
