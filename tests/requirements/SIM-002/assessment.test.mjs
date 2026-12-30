// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { committedPence, simulationStep } from "../../../src/lib/simulation.ts"
import { recoverSimulationRun } from "../../../src/server/simulation-store.ts"
import { parseSimulationReply, simulationMaterial, simulationInput } from "../../../src/server/simulation-exchange.ts"
import { agreement, assessment, position, routes, shared } from "./simulation-fixture.mjs"

const order = ["payment", "acceptance", "services"]
const draft = { order, clauses: Object.fromEntries(agreement.map(({ text }, i) =>
  [order[i], { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }])) }
const setup = { ...shared, focus: "payment", routes, rounds: 2 }
const material = simulationMaterial(draft, setup)
const read = (reply, role = "arbiter", round = 2, drafting = true) =>
  parseSimulationReply(JSON.stringify(reply), material, 12, role, round, routes[role], drafting)

test("SIM-002 the arbiter receives both released positions and the pinned terms without speaker model details or internal IDs", () => {
  const statements = [1, 2].flatMap(round => ["claimant", "respondent"].map(side => read(position(side, round), side, round)))
  const run = { setup, statements }
  const input = JSON.parse(simulationInput(run, material, "arbiter", 2))
  assert.equal(input.role, "arbiter")
  assert.deepEqual(input.case, shared)
  assert.equal(input.transcript.length, 4)
  assert.deepEqual(input.transcript.at(-1), { side: "respondent", round: 2, ...position("respondent", 2) })
  assert(!JSON.stringify(input).includes("gpt-"))
  const result = read(assessment)
  assert.equal(result.model, routes.arbiter)
  assert.equal(result.citations[1].revision, 12)
  assert.equal(result.citations[0].clause, setup.focus)
  assert.equal(read(assessment, "arbiter", 2, false), null)
  const { amendment, effect, ...reviewOnly } = assessment
  assert(read(reviewOnly, "arbiter", 2, false))
  assert.equal(read({ ...assessment, effect: "" }), null)
  assert.equal(read({ ...assessment, amendment: "<b>replace</b>" }), null)
})

test("SIM-002 reject a one-sided assessment, invented evidence, fake outcomes and forged party identities", () => {
  const { citations } = assessment
  for (const change of [
    { respondent: undefined }, { missing: "" }, { disputed: " " }, { reasoning: null },
    { respondent: { ...assessment.respondent, weakness: "" } }, { probability: 0.9 }, { winner: "claimant" },
    { citations: [] }, { citations: [citations[1]] }, { citations: [citations[0], citations[0]] },
    { citations: [{ clause: "1", quote: "never happened" }] }, { citations: [{ ...citations[0], clause: "payment" }] },
    { citations: [{ ...citations[0], revision: 14 }] },
  ]) assert.equal(read({ ...assessment, ...change }), null, JSON.stringify(change))
  const claim = position("claimant", 1)
  for (const extra of [{ model: "judge" }, { side: "respondent" }, { round: 4 }, { argument: " " }]) {
    assert.equal(read({ ...claim, ...extra }, "claimant", 1), null)
  }
  const repeated = JSON.stringify(assessment).replace('"disputed":', '"disputed":"inserted","disputed":')
  assert.equal(parseSimulationReply(repeated, material, 12, "arbiter", 2, routes.arbiter, true), null)
})

test("SIM-002 reject explicit win percentages in assessments but preserve contract rates and exact citations", () => {
  for (const reasoning of [
    "The Supplier has a 95% chance of winning in court.",
    "The odds of success are 60 per cent.",
    "With a 10% deposit the Client is 72.5% likely to prevail.",
    "Вероятность выигрыша в суде — 80,5 %.",
    "С вероятностью 82% суд удовлетворит иск.",
    "У клиента 70 процентов шансов на победу.",
  ]) assert.equal(read({ ...assessment, reasoning }), null, reasoning)
  assert.equal(read({ ...assessment, claimant: { ...assessment.claimant, strength: "Win probability: 75%" } }), null)
  assert.equal(read({ ...assessment, effect: "Шансы выиграть дело вырастут до 90%." }), null)
  assert(read({ ...assessment, amendment: "Charge 8% annual interest on arrears.",
    reasoning: "The 10% deposit affects the chances of success. Пеня составляет 0,1 % в день." }))

  const quote = "No adviser may promise a 90% chance of winning."
  const terms = structuredClone(draft)
  terms.clauses.payment.content[0].content[0].text = quote
  const reply = { ...assessment, citations: [{ clause: "1", quote }] }
  const result = parseSimulationReply(JSON.stringify(reply), simulationMaterial(terms, setup), 12, "arbiter", 2, routes.arbiter, true)
  assert.equal(result.citations[0].quote, quote)
})

test("SIM-002 a lost request keeps its maximum cost and never leaks an unfinished round on retry", () => {
  const run = { setup, statements: [read(position("respondent", 1), "respondent", 1)],
    pendingUntil: Date.now() + 120000, charges: [{ status: "pending", maxPence: 29 }, { status: "settled", pence: 4, maxPence: 20 }] }
  assert.equal(recoverSimulationRun(run), run)
  const recovered = recoverSimulationRun({ ...run, pendingUntil: Date.now() - 1 })
  assert.equal(recovered.pendingUntil, undefined)
  assert.equal(recovered.charges[0].status, "uncertain")
  assert.equal(committedPence(recovered), 33)
  assert.deepEqual(simulationStep(recovered).missing, ["claimant"])
  assert.deepEqual(JSON.parse(simulationInput(recovered, material, "claimant", 1)).transcript, [])
})
