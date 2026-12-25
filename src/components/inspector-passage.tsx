// SPDX-License-Identifier: AGPL-3.0-only
import { Fragment, type ReactNode } from "react"
import type { JSONContent } from "@tiptap/core"
import { useTranslations } from "next-intl"
import type { ClauseNumbering } from "@/lib/clause-hierarchy"
import type { PassageHighlights, PassageRange } from "@/lib/clause-wording-diff"
import { contractParagraphs, dependencyMark, isTarget, listNumbering, type Target } from "@/lib/contract"
import { passageInlineText } from "@/lib/passage-inline-text"

const textMarks = { bold: "strong", italic: "em", strike: "s", underline: "u", code: "code" } as const

function formatText(node: JSONContent, text: ReactNode) {
  return (node.marks ?? []).reduce<ReactNode>((content, mark) => {
    if (mark.type === dependencyMark) return <span className="dependent-wording">{content}</span>
    if (!Object.hasOwn(textMarks, mark.type)) return content
    const Mark = textMarks[mark.type as keyof typeof textMarks]
    return <Mark>{content}</Mark>
  }, text)
}

function highlightText(text: string, ranges?: readonly PassageRange[]) {
  if (!ranges?.length) return text
  const parts: ReactNode[] = []
  let offset = 0
  for (const { start, end } of ranges) {
    if (start > offset) parts.push(text.slice(offset, start))
    parts.push(<mark key={start} className="passage-difference">{text.slice(start, end)}</mark>)
    offset = end
  }
  parts.push(text.slice(offset))
  return parts
}

export function InspectorPassage({ body, order, open, highlights }: {
  body: JSONContent
  order: ClauseNumbering
  open?: (target: Target) => void
  highlights?: PassageHighlights
}) {
  const t = useTranslations("contractEditor")
  if (!contractParagraphs(body).some(paragraph => paragraph.content?.length)) {
    return <p className="passage">{t("emptyClause")}</p>
  }

  function renderBlock(block: JSONContent, index: number): ReactNode {
    if (block.type === "bulletList" || block.type === "orderedList") {
      const items = block.content?.map((item, index) => <li key={index}>{item.content?.map(renderBlock)}</li>)
      if (block.type === "bulletList") return <ul key={index}>{items}</ul>
      const { start, type } = listNumbering(block)
      return <ol key={index} start={start} type={type}>{items}</ol>
    }
    if (block.type === "table") return <div key={index} className="tableWrapper">
      <table><tbody>{block.content?.map((row, number) => <tr key={number}>{row.content?.map((cell, column) => {
        const Cell = cell.type === "tableHeader" ? "th" : "td"
        return <Cell key={column}>{cell.content?.map(renderBlock)}</Cell>
      })}</tr>)}</tbody></table>
    </div>
    return <p key={index}>{block.content?.map((node, run) => {
      if (node.type === "hardBreak") return <br key={run} />
      const text = highlightText(passageInlineText(node, order), highlights?.get(node))
      const target = node.attrs?.target
      if (node.type === "reference" && isTarget(target)) {
        return open ? <button key={run} className="inline-reference" type="button" onClick={() => open?.(target)}>{text}</button>
          : <span key={run}>{text}</span>
      }
      if (node.type === "footnote") return <span key={run} className="passage-footnote">{text}</span>
      return <Fragment key={run}>{formatText(node, text)}</Fragment>
    })}</p>
  }

  return <div className="passage">{body.content?.map(renderBlock)}</div>
}
