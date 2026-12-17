// SPDX-License-Identifier: AGPL-3.0-only
import { Fragment, type ReactNode } from "react"
import type { JSONContent } from "@tiptap/core"
import { contractParagraphs, isTarget, listNumbering, referenceText, type ClauseId, type Target } from "@/lib/contract"

import { readTextVariable } from "@/lib/text-variables"

const textMarks = { bold: "strong", italic: "em", strike: "s", underline: "u", code: "code" } as const

function formatText(node: JSONContent) {
  return (node.marks ?? []).reduce<ReactNode>((text, mark) => {
    if (!Object.hasOwn(textMarks, mark.type)) return text
    const Mark = textMarks[mark.type as keyof typeof textMarks]
    return <Mark>{text}</Mark>
  }, node.text)
}

export function InspectorPassage({ body, order, open }: {
  body: JSONContent
  order: readonly ClauseId[]
  open?: (target: Target) => void
}) {
  if (!contractParagraphs(body).some(paragraph => paragraph.content?.length)) {
    return <p className="passage">This clause has no text.</p>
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
      const target = node.attrs?.target
      if (node.type === "reference" && isTarget(target)) {
        const label = referenceText(target, order, node.attrs?.wording)
        return open ? <button key={run} className="inline-reference" type="button" onClick={() => open?.(target)}>{label}</button>
          : <span key={run}>{label}</span>
      }
      if (node.type === "footnote") return <span key={run} className="passage-footnote"> [{node.attrs?.text}]</span>
      if (node.type === "hardBreak") return <br key={run} />
      if (node.type === "textVariable") return <Fragment key={run}>{formatText({ ...node, text: readTextVariable(node.attrs)?.value })}</Fragment>
      return <Fragment key={run}>{formatText(node)}</Fragment>
    })}</p>
  }

  return <div className="passage">{body.content?.map(renderBlock)}</div>
}
