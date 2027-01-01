// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { resolveChatQuotes, wordingSize } from "../../../src/lib/chat-quotes.ts"

const paragraph = (...content) => ({ type: "paragraph", content })
const text = text => ({ type: "text", text })
const draft = (...content) => ({ order: ["services"], clauses: { services: { type: "doc", content } } })
const range = (from, to) => ({ clause: "services", from, to })

test("OPS-008 repeated and overlapping quotes count only their original positions across formatting and paragraphs", () => {
  const source = draft(paragraph(text("Go"), { ...text(" 🔵"), marks: [{ type: "bold" }] }),
    paragraph(text("Go 🔵")), paragraph())
  const first = range(1, 6)
  const second = range(8, 13)
  const resolve = ranges => resolveChatQuotes(source, 1, ranges)
  assert.equal(resolve([first, range(1, 3), range(4, 6)]).wholeSelection, false)
  assert.equal(resolve([range(11, 13), range(8, 10), first, range(1, 3)]).wholeSelection, true)
  assert.equal(resolve([second, range(1, 2), range(4, 6)]).wholeSelection, false)
  assert.equal(resolve([first, second]).wholeSelection, true)
  assert.equal(resolve([first, range(11, 12)]), null)
})

test("OPS-008 visible inline wording remains outside plain quotes and large source lengths are capped", () => {
  const sole = [range(1, 4)]
  const quote = (...nodes) => resolveChatQuotes(draft(paragraph(text("Pay"), ...nodes)), 1, sole)
  assert.equal(quote({ type: "hardBreak" }).wholeSelection, true)
  assert.equal(quote({ type: "footnote", attrs: { text: "within 30 days" } }).wholeSelection, false)
  assert.equal(quote({ type: "reference", attrs: { target: "services" } }).wholeSelection, false)
  assert.equal(wordingSize(draft(paragraph(text("a".repeat(5000))))), 4001)
})
