// SPDX-License-Identifier: AGPL-3.0-only
import {
  AlignmentType, Bookmark, Document, Footer, FootnoteReferenceRun, Header, HeadingLevel, ImageRun, InternalHyperlink, LevelFormat, LevelSuffix, PageBreak, PageNumber, Packer, Paragraph, Tab, Table, TableCell, TableRow, TabStopType, Textbox, TextRun, WidthType,
  type NumberingDefinition, type ParagraphChild,
} from "docx"
import type { ClauseId, ClientBlock, ClientDraft, ClientInline } from "./contract"
import { letterheadLogoSize, type LetterheadLogoImage } from "./letterhead-logo.ts"

import { letterheadBodySize, letterheadListIndent, letterheadPaper, letterheadTypefaces, letterheadWatermarkColour, letterheadWatermarks, plainLetterhead, resolveLetterheadLogoAlignment, type LetterheadStyle } from "./letterheads.ts"

const logoAlignment = { left: AlignmentType.LEFT, centre: AlignmentType.CENTER, right: AlignmentType.RIGHT }

function bookmarkName(id: ClauseId) {
  // Word bookmark names have a 40-character limit. Added clause IDs carry a UUID.
  return "cc_" + (id.startsWith("clause-") ? id.slice(7).replaceAll("-", "") : id)
}

function writeInline(inline: ClientInline, footnotes: Paragraph[][], footnoteSize: number): ParagraphChild {
  switch (inline.kind) {
    case "break":
      return new TextRun({ break: 1 })
    case "footnote": {
      const entries = inline.text.split(/\r?\n/).map(line => new Paragraph({
        children: [new TextRun({ text: line, size: footnoteSize })],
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

function twips(millimetres: number) {
  return Math.round(millimetres * 1440 / 25.4)
}

const listFormats = {
  "1": LevelFormat.DECIMAL, a: LevelFormat.LOWER_LETTER, A: LevelFormat.UPPER_LETTER,
  i: LevelFormat.LOWER_ROMAN, I: LevelFormat.UPPER_ROMAN,
} as const

export function writeDraftDocx(draft: ClientDraft, style: Readonly<LetterheadStyle> = plainLetterhead, logo?: LetterheadLogoImage): Promise<Blob> {
  const size = letterheadPaper[style.paper]
  const margin = twips(style.margin)
  const colour = style.colour.slice(1).toUpperCase()
  const watermark = style.watermark ? letterheadWatermarks[style.watermark] : ""
  const bodyFont = { font: letterheadTypefaces[style.typeface].word, size: (style.bodyFontSize ?? letterheadBodySize.default) * 2, color: "141414", language: { value: "en-GB" } }
  const coverAlignment = style.cover ? AlignmentType.CENTER : undefined
  const coverSpacing = style.cover ? twips(40) : undefined
  const title = new Paragraph({
    heading: HeadingLevel.TITLE, alignment: coverAlignment,
    children: [new TextRun({ text: draft.title, size: 50, color: colour })],
  })
  const parties = [draft.supplier, draft.client].filter(Boolean).join(" and ")
  const footnotes: Paragraph[][] = []
  const footnoteSize = style.footnoteFontSize === undefined ? 19 : style.footnoteFontSize * 2
  const listIndent = (style.listIndent ?? letterheadListIndent.default) * 20
  let listId = 0

  function writeText(content: ClientInline[], depth: number, reference?: NumberingDefinition, header?: boolean) {
    return new Paragraph({
      children: content.map(inline => writeInline(inline, footnotes, footnoteSize)), widowControl: true,
      numbering: reference && { reference, level: depth },
      indent: !reference && depth > 0 ? { left: depth * listIndent } : undefined,
      style: header ? "ContractTableHeader" : undefined,
    })
  }

  function writeBlock(block: ClientBlock, depth = 0): (Paragraph | Table)[] {
    if (block.kind === "paragraph") return [writeText(block.content, depth)]
    if (block.kind === "page-break") return [new Paragraph({ children: [new PageBreak()] })]
    if (block.kind === "table") {
      return [new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: block.rows.map((row, index) => new TableRow({
          tableHeader: index === 0 && row.every(cell => cell.header),
          children: row.map(cell => new TableCell({
            children: cell.paragraphs.map(paragraph => writeText(paragraph.content, 0, undefined, cell.header)),
          })),
        })),
      })]
    }
    const ordered = block.kind === "orderedList"
    const reference: NumberingDefinition = {
      reference: `contract-list-${++listId}`,
      levels: [{
        level: depth,
        format: ordered ? listFormats[block.type] : LevelFormat.BULLET,
        text: ordered ? `%${depth + 1}.` : "•",
        start: ordered ? block.start : 1,
        suffix: LevelSuffix.SPACE,
        style: { paragraph: { indent: { left: (depth + 1) * listIndent, hanging: 210 } } },
      }],
    }
    return block.items.flatMap(([first, ...rest]) => {
      if (first?.kind !== "paragraph") throw Error("A contract list item needs an opening paragraph")
      return [writeText(first.content, depth, reference), ...rest.flatMap(child => writeBlock(child, depth + 1))]
    })
  }

  const clauseHeadings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6]
  const content = draft.clauses.flatMap(clause => [
    new Paragraph({
      heading: clauseHeadings[Math.min(clause.depth ?? 0, clauseHeadings.length - 1)],
      children: [new Bookmark({
        id: bookmarkName(clause.id),
        children: [new TextRun({ text: clause.heading, bold: true, size: 26, color: colour })],
      })],
    }),
    ...clause.blocks.flatMap(block => writeBlock(block)),
  ])

  const contents = style.contents && draft.clauses.length ? [
    new Paragraph({ keepNext: true, spacing: { before: 240, after: 80 },
      children: [new TextRun({ text: "Contents", bold: true, size: 26, color: colour })],
    }),
    ...draft.clauses.map(clause => new Paragraph({
      ...(clause.depth && { indent: { left: Math.min(clause.depth, 6) * 240 } }),
      children: [new InternalHyperlink({ anchor: bookmarkName(clause.id), children: [new TextRun({
        text: clause.heading, style: "Hyperlink",
      })] })],
    })),
  ] : []

  const pageHeader = (line?: string) => new Header({ children: [new Paragraph({
    spacing: line ? { after: 0 } : undefined,
    children: [
      ...(line ? [new TextRun({ text: line, size: 16, color: colour, font: bodyFont.font })] : []),
      ...(watermark ? [new Textbox({
        style: {
          position: "absolute", positionHorizontal: "center", positionHorizontalRelative: "page",
          positionVertical: "center", positionVerticalRelative: "page", width: "420pt", height: "65pt",
          wrapStyle: "none", zIndex: -251658752,
        },
        children: [new Paragraph({ alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: watermark.toUpperCase(), bold: true, font: "Arial", size: 92,
            color: letterheadWatermarkColour.slice(1).toUpperCase() })],
        })],
      })] : []),
    ],
  })] })
  const pageFooter = () => new Footer({ children: [new Paragraph({
    alignment: style.footer ? AlignmentType.LEFT : AlignmentType.RIGHT,
    tabStops: style.footer ? [{ type: TabStopType.RIGHT, position: twips(size.width) - 2 * margin }] : undefined,
    children: [new TextRun({ size: 18, children: style.footer
      ? [style.footer, new Tab(), PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES]
      : [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES],
    })],
  })] })

  const document = new Document({
    title: draft.title,
    creator: "Crossclause",
    footnotes: footnotes.length ? Object.fromEntries(footnotes.map((children, index) => [index + 1, { children }])) : undefined,
    styles: { default: {
      document: { run: bodyFont, paragraph: { spacing: { after: 120, line: 335 } } },
      title: { run: bodyFont, paragraph: { keepNext: true, spacing: { after: 160 } } },
      heading1: { run: bodyFont, paragraph: { keepNext: true, spacing: { before: 240, after: 80 } } },
    }, paragraphStyles: [{
      id: "ContractTableHeader", name: "Contract table header", basedOn: "Normal", run: { bold: true },
    }] },
    sections: [{
      properties: {
        ...(style.runningHeader && { titlePage: true }),
        page: { size: { width: twips(size.width), height: twips(size.height) },
          margin: { top: margin, bottom: margin, left: margin, right: margin,
            ...(style.runningHeader && { header: twips(style.margin / 2) }) } },
      },
      headers: style.runningHeader
        ? { default: pageHeader(style.runningHeader), first: pageHeader() }
        : watermark ? { default: pageHeader() } : undefined,
      footers: { default: pageFooter(), ...(style.runningHeader && { first: pageFooter() }) },
      children: [
        ...(logo ? [new Paragraph({ keepNext: true, alignment: logoAlignment[resolveLetterheadLogoAlignment(style)],
          spacing: { before: coverSpacing, after: 160 },
          children: [new ImageRun({ data: logo.data, type: "png", transformation: letterheadLogoSize(logo.width, logo.height),
            altText: { title: "Company logo", description: "Company logo", name: "Company logo" } })],
        })] : []),
        ...(style.heading ? [new Paragraph({ keepNext: true, alignment: coverAlignment,
          spacing: { before: logo ? undefined : coverSpacing, after: 160 },
          children: [new TextRun({ text: style.heading, bold: true, color: colour })] })] : []),
        new Paragraph({ keepNext: true, alignment: coverAlignment,
          spacing: !logo && !style.heading && coverSpacing ? { before: coverSpacing } : undefined,
          children: [new TextRun({ text: "Draft", bold: true, size: 20 })] }),
        title,
        ...(parties ? [new Paragraph({ text: parties, alignment: coverAlignment })] : []),
        ...(style.cover && content.length ? [new Paragraph({ children: [new PageBreak()] })] : []),
        ...contents,
        ...content,
      ],
    }],
  })
  return Packer.toBlob(document)
}
