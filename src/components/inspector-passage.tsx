// SPDX-License-Identifier: AGPL-3.0-only
import { Fragment, type ReactNode } from "react"
import type { JSONContent } from "@tiptap/core"
import { isTarget, referenceText, type ClauseId, type Target } from "@/lib/contract"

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
  if (!body.content?.some(paragraph => paragraph.content?.length)) return <p className="passage">This clause has no text.</p>

  return <div className="passage">
    {body.content.map((paragraph, index) => <p key={index}>
      {paragraph.content?.map((node, run) => {
        const target = node.attrs?.target
        if (node.type === "reference" && isTarget(target)) {
          const label = referenceText(target, order, node.attrs?.wording)
          return open ? <button key={run} className="inline-reference" type="button" onClick={() => open(target)}>{label}</button>
            : <span key={run}>{label}</span>
        }
        if (node.type === "footnote") return <span key={run} className="passage-footnote"> [{node.attrs?.text}]</span>
        if (node.type === "hardBreak") return <br key={run} />
        return <Fragment key={run}>{formatText(node)}</Fragment>
      })}
    </p>)}
  </div>
}
