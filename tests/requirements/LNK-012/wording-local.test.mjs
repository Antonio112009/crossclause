// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { localTrial } from "../../../src/lib/wording-local.ts"
import { trialPaths } from "../../../src/lib/wording-trial.ts"

const root = "p/main:services", linked = "q/other:services"
const delivery = "The supplier must deliver the brochures within 20 days after signature."
const artwork = "The customer may provide final artwork up to 15 days after signature."
const trial = delivery.replace("20", "10")
function map(text, related = artwork) {
  return {
    contracts: [{ id: "p/main", nodes: [{ key: root, text }] }, { id: "q/other", nodes: [{ key: linked, text: related }] }],
    links: [{ from: linked, to: root, types: [], semantic: { id: "confirmed", changed: false } }],
    unresolved: [],
  }
}

test("LNK-012 try a shorter delivery period from both perspectives without mutating the map", () => {
  const saved = map(delivery)
  const before = structuredClone(saved)
  const supplier = localTrial(saved, root, trial, "supplier")
  assert.deepEqual(supplier, [
    { key: root, kind: "loss", message: "lessTime", args: { before: "20 days", after: "10 days" } },
    { key: linked, kind: "conflict", message: "timing", args: { delivery: "10 days", input: "15 days" } },
  ])
  const customer = localTrial(saved, root, trial, "customer")
  assert.equal(customer[0].kind, "followUp")
  assert.deepEqual(customer[1], supplier[1])
  for (const unchanged of [delivery, "  ", "  " + delivery]) {
    assert.deepEqual(localTrial(saved, root, unchanged, "supplier"), [])
  }
  assert.deepEqual(localTrial(saved, "missing", trial, "supplier"), [])
  assert.deepEqual(saved, before)
})

test("LNK-012 compare only newly crossed dates with the same clock and an identifiable input", () => {
  for (const input of [
    artwork.replace("signature", "delivery"), artwork.replace("days", "working days"),
    artwork.replace("artwork", "a tax receipt"), artwork.replace("15", "15 or 20"),
    artwork.replace("15", "25"), artwork.replace("15", "5"), artwork.replace("may", "must not"),
    artwork.replace("provide", "request that the supplier provide"),
    "Artwork is supplied on request. The invoice is due within 15 days after signature.",
  ]) {
    assert.deepEqual(localTrial(map(delivery, input), root, trial, "supplier").at(-1),
      { key: linked, kind: "followUp", message: "confirmed" }, input)
  }
  for (const change of [
    trial.replace("days", "working days"), trial.replace("signature", "receipt of the artwork"),
    trial.replace("10", "10 to 15"), trial.replace("10", "12.5"), trial.replace("must", "must not"),
  ]) assert(!localTrial(map(delivery), root, change, "supplier").some(row => row.kind === "conflict"), change)

  const later = localTrial(map(trial, artwork.replace("15", "5")), linked, artwork, "customer")
  assert.equal(later.find(row => row.key === root).kind, "conflict")
})

test("LNK-012 keep the obligation, actor, units and commercial basis fixed for directional checks", () => {
  const check = (text, from, to, role = "supplier") =>
    localTrial(map(text), root, text.replace(from, to), role).find(row => row.key === root)
  const promise = "The customer must pay the invoice within 30 days."
  assert.equal(check(promise, "must", "may").message, "theirChoice")
  assert.equal(check(promise, "must", "may", "customer"), undefined)
  assert.equal(check(promise, "30", "60").message, "longerWait")
  assert.equal(check(promise, "30", "60", "customer").kind, "followUp")
  assert.equal(check(promise.replace("must", "must not"), "must", "may"), undefined)
  assert.equal(check("The supplier may refund the charge.", "may", "shall").message, "ourDuty")
  const limit = "Each party’s total liability in a contract year is limited to 150% of the Charges paid under clause 5."
  assert.equal(check(limit, "150%", "200%").message, "capHigher")
  assert.equal(check(limit, "150%", "100%", "customer").message, "capLower")
  assert.equal(check(limit, "150% of the Charges", "200% of the net Charges"), undefined)
  const cash = "The supplier’s liability is capped at £12,000."
  assert.equal(check(cash, "12", "22").kind, "loss")
  assert.equal(check(cash, "12", "22", "customer").kind, "followUp")
  assert.equal(check(cash, "£12,000", "$22,000"), undefined)
  assert.equal(check(cash.replace("12,000", "12.50"), "12", "22"), undefined)
})

test("LNK-012 compare Russian obligations and flag a prohibition only on matching linked duties", () => {
  const clause = "Исполнитель должен доставить товар в течение 20 дней после подписания договора."
  const input = "Клиент может предоставить макет в течение 15 дней после подписания договора."
  assert.deepEqual(localTrial(map(clause, input), root, clause.replace("20", "10"), "supplier").map(r => r.kind),
    ["loss", "conflict"])
  const rule = "Клиент должен передавать данные."
  assert.equal(localTrial(map(rule), root, "Клиент вправе передавать данные.", "supplier")[0].kind, "loss")
  const inverted = "Клиент не должен передавать данные."
  const linkedRule = related => localTrial(map(rule, related), root, inverted, "supplier").find(row => row.key === linked)
  assert.equal(linkedRule(rule).message, "opposite")
  for (const changed of ["Клиент должен передавать файлы.", "Исполнитель должен передавать данные.", inverted]) {
    assert.equal(linkedRule(changed).kind, "followUp")
  }
})

test("LNK-012 traverse each direction separately across cycles and omit absent endpoints", () => {
  const graph = map(delivery)
  const definition = "p/main:definitions", hidden = "p/main:termination", downstream = "q/other:payment"
  graph.contracts[0].nodes.push({ key: definition, text: "Delivery means handover." }, { key: hidden, text: "Another reference." })
  graph.contracts[1].nodes.push({ key: downstream, text: "Payment on delivery." })
  graph.links.push({ from: root, to: definition, types: ["definition"] },
    { from: hidden, to: definition, types: [] }, { from: downstream, to: linked, types: ["obligation"] },
    { from: linked, to: downstream, types: [] })
  assert.deepEqual(trialPaths(graph, root).get(downstream), { direction: "incoming", via: [linked] })
  const inspect = () => localTrial(graph, root, "New wording.", "supplier").map(row => [row.key, row.message])
  assert.deepEqual(inspect(), [[linked, "confirmed"], [downstream, "downstream"], [definition, "definition"]])
  graph.unresolved.push({ from: definition, target: "missing" })
  graph.contracts.pop()
  assert.deepEqual(inspect(), [[definition, "broken"]])
})
