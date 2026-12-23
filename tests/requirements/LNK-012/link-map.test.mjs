// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { currentChain, linkExcerpt, linkMap } from "../../../src/lib/link-map.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const link = (target, attrs) => ({ type: "reference", attrs: { target, ...attrs } })
const paragraph = (...content) => ({ type: "paragraph", content })
const text = value => ({ type: "text", text: value })

function fixture() {
  const draft = structuredClone(readDraft(null))
  for (const id of draft.order) draft.clauses[id].content = [paragraph(text("Synthetic wording."))]
  return draft
}

test("LNK-012 groups links by destination, resolves defined terms and leaves out links to the same clause", () => {
  const draft = fixture()
  draft.clauses.payment.content = [paragraph(link("acceptance"), link("business-day"), link("payment")),
    paragraph(link("acceptance", { relationship: "obligation" }))]
  assert.deepEqual(linkMap(draft), { unresolved: [], links: [
    { from: "payment", to: "acceptance", types: ["cross-reference", "obligation"] },
    { from: "payment", to: "definitions", types: ["definition"] },
  ] })
})

test("LNK-012 reports links to a removed clause apart from working links", () => {
  const draft = fixture()
  draft.clauses.payment.content = [paragraph(link("acceptance", { wording: "the acceptance test" }), link("acceptance"), link("services"))]
  assert.deepEqual(linkMap(removeClause(draft, "acceptance")), {
    links: [{ from: "payment", to: "services", types: ["cross-reference"] }],
    unresolved: [{ from: "payment", target: "acceptance", wording: "the acceptance test" }],
  })
})

test("LNK-012 ends a chain where the working draft no longer supports the next step", () => {
  const draft = fixture()
  draft.clauses.payment.content = [paragraph(link("acceptance"))]
  draft.clauses.acceptance.content = [paragraph(link("definitions"))]
  const chain = ["payment", "acceptance", "definitions"]
  assert.deepEqual(currentChain(chain, draft.order, linkMap(draft).links), chain)
  draft.clauses.acceptance.content = [paragraph(text("No link."))]
  assert.deepEqual(currentChain(chain, draft.order, linkMap(draft).links), ["payment", "acceptance"])
  assert.deepEqual(currentChain(chain, removeClause(draft, "payment").order, []), [])
})

test("LNK-012 quotes the referring words with a bounded context", () => {
  const draft = fixture()
  const body = { type: "clause", content: [paragraph(text("Unrelated.")),
    paragraph(text("a".repeat(200) + " under "), link("acceptance", { wording: "the test" }), text(" within 30 days."))] }
  const numbering = draft.order
  const quote = linkExcerpt(body, "acceptance", numbering)
  assert.equal(quote.words, "the test")
  assert.equal(quote.after, " within 30 days.")
  assert.match(quote.before, /^…a+ under $/)
  assert(quote.before.length <= 91)
  assert.equal(linkExcerpt(body, "services", numbering), undefined)
})

test("LNK-012 follows chains, shows affected clauses and returns to the same place in the text in Chromium", () =>
  runBrowserFixture("tests/requirements/LNK-012/link-map-browser.mjs"))
