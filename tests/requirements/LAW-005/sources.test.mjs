// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { suggestTopic, researchTopics } from "../../../src/lib/legal-research.ts"
import { lookUpResearch } from "../../../src/server/legal-research.ts"
import { parseAgentSuggestions } from "../../../src/server/agent-suggestions.ts"
import { assessment, feed, statute, caseUrl, sectionUrl, summary } from "./research-fixture.mjs"

const xml = body => new Response(body, { headers: { "content-type": "application/xml" } })
function sources(t, transform) {
  t.mock.property(process, "env", { ...process.env, CROSSCLAUSE_ONLINE_RESEARCH: "1", CROSSCLAUSE_LEGAL_RESEARCH: "1" })
  return t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error")
    assert.equal(options.cache, "no-store")
    if (url === sectionUrl(3) + "/data.xml") return transform("section", statute(3))
    if (url === sectionUrl(11) + "/data.xml") return xml(statute(11))
    if (url.startsWith("https://caselaw.nationalarchives.gov.uk/atom.xml?")) return transform("cases", feed)
    throw Error("Unexpected source")
  })
}

test("LAW-005 topic inference uses only defined topics, declines unknowns and respects the selected language", () => {
  for (const [text, topic] of [
    ["Ограничение ответственности", "liability"], ["Просрочка оплаты", "payment"], ["reasonable care", "services"],
    ["Права третьих лиц", "thirdParty"], ["sale of goods", "goods"], ["personal injury", "negligence"],
  ]) {
    assert.equal(suggestTopic(text), topic)
    assert.equal(researchTopics[topic].sections.length, 2)
  }
  assert.equal(suggestTopic("Is this clear?"), undefined)
})

test("LAW-005 refuse changed, inactive, ambiguous, unsafe or oversized XML and recover only on a fresh lookup", async t => {
  const lookup = () => lookUpResearch("liability", assessment)
  let makeSection
  const get = sources(t, (kind, raw) => kind === "section" ? makeSection(raw) : xml(raw))
  for (makeSection of [
    () => xml(statute(11)), raw => xml(raw.replace("section-3", "section-5")),
    raw => xml(raw.replace("<P1 ", '<P1 Status="Prospective" ')),
    raw => xml(raw.replace("<P1 ", '<P1 RestrictExtent="S" ')),
    raw => xml(raw.replace("<Text>", '<Text Match="false">')),
    raw => xml(raw.replace("<Text>", '<Text AltVersionRefs="other">')),
    raw => xml(raw.replace("</Text>", "")), raw => xml("<!DOCTYPE test>" + raw),
    raw => xml(raw.replace("<Text>", "<Unexpected/><Text>")), raw => xml(raw.replace("2024-01-01", "2024-02-31")),
    raw => xml(raw.replace("<Text>", "<Text>" + " ".repeat(262144))),
    raw => new Response(raw, { headers: { "content-type": "text/html" } }),
    () => Response.redirect("https://example.org"), () => { throw Error("offline") },
  ]) assert.equal(await lookup(), null)
  makeSection = raw => xml(raw.replace("<P1 ", '<ukm:UnappliedEffects xmlns:ukm="http://www.legislation.gov.uk/namespaces/metadata"/><P1 '))
  const result = await lookup()
  assert.equal(result.statutes[0].outstanding, true)
  assert.equal(result.cases[0].url, caseUrl)
  assert.equal(get.mock.callCount(), 45)
})

test("LAW-005 only a matching case link and neutral citation within the assessment date may be shown", async t => {
  let body
  sources(t, (kind, raw) => kind === "section" ? xml(raw) : xml(body))
  for (body of [
    feed.replace(caseUrl, caseUrl + "/data.xml"), feed.replace(caseUrl, "https://example.org"),
    feed.replace("EWCA Civ 1", "EWCA Civ 2"), feed.replace("2020-01-06", "2026-01-06"),
    feed.replace("slug=", "ignore="),
  ]) assert.deepEqual((await lookUpResearch("liability", assessment)).cases, [])
  body = "<unavailable/>"
  const result = await lookUpResearch("liability", assessment)
  assert.equal(result.cases, null)
  assert.equal(result.statutes.length, 2)
})

test("LAW-005 enforce independent statutory citations on risks and each edit, reject inventions and duplicate keys", () => {
  const draft = { order: ["services"], clauses: { services: { type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Pay soon." }] }] } } }
  const valid = { summary, sources: ["S1"], edits: [{ clause: "1", original: "soon", replacement: "in 10 days",
    reason: "Unclear timing.", expectedEffect: "Specific deadline.", sources: ["S2"] }] }
  const parse = text => parseAgentSuggestions(text, draft, draft.order, ["S1", "S2"])
  const result = parse(JSON.stringify(valid))
  assert.deepEqual(result.sources, ["S1"])
  assert.deepEqual(result.edits[0].sources, ["S2"])
  assert.equal(parse(JSON.stringify(valid).replace('{"summary"', '{"summary":"bad","summary"')), null)
  for (const sources of [undefined, null, [], ["S3"], ["S1", "S1"], [caseUrl]]) {
    assert.equal(parse(JSON.stringify({ ...valid, sources })), null)
    assert.equal(parse(JSON.stringify({ ...valid, edits: [{ ...valid.edits[0], sources }] })), null)
  }
  for (const claim of [caseUrl, "See S999", "According to [2020] UKSC 34", "The law says “invented obligation”"]) {
    assert.equal(parse(JSON.stringify({ ...valid, summary: claim })), null)
    assert.equal(parse(JSON.stringify({ ...valid, edits: [{ ...valid.edits[0], reason: claim }] })), null)
  }
})
