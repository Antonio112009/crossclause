// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { button, requests, withAgreement } from "../SIM-003/semantic-setup.mjs"
import { responseFor, terms, updated } from "../SIM-003/semantic-fixture.mjs"

await withAgreement(["review", "drafting"], async ({ page, home, order, scope, pool, address, preview }) => {
  async function suggest(panel, agreement = scope, url = address) {
    const initial = requests().length
    await panel.locator("[data-semantic-toggle]").click()
    await panel.locator("[data-semantic-strengthen]").check()
    const sent = await preview(panel)
    assert.match(sent.instructions, /coordinated change set/)
    assert.equal(requests().length, initial)
    await panel.locator("[data-semantic-confirm]").click()
    const proposal = panel.locator("[data-semantic-proposal]")
    await proposal.waitFor()
    const impact = proposal.locator('[data-proposal-impact="ready"]')
    await impact.waitFor()
    assert.equal(await impact.locator("[data-pi-changed]").count(), 2)
    const rows = proposal.locator("[data-semantic-edit]")
    assert.equal(await rows.count(), 2)
    assert.deepEqual(await rows.locator("del").allTextContents(), terms.slice(0, 2))
    assert.deepEqual(await rows.locator("ins").allTextContents(), updated.slice(0, 2))
    for (const [i, edit] of responseFor(sent).edits.entries()) {
      const content = await rows.nth(i).innerText()
      assert(content.includes(edit.reason) && content.includes(edit.expectedEffect))
      assert.equal(await rows.nth(i).locator("a").evaluate(a => a.href), url + "?revision=2&clause=" + order[i])
    }
    assert.equal(requests().length, initial + 1)
    assert.equal((await readContract(pool, agreement)).revision, 2)
    return proposal
  }

  await page.goto(address)
  await openPanelTab(page, "Checks")
  await button(page.locator(".inspector"), "Scenario checks").click()
  const library = page.locator(".scenario-library")
  await library.locator("[data-scenario=silence] button").click()
  const starter = library.locator("[data-semantic-review=silence]")
  const set = await suggest(starter)
  await set.locator("[data-semantic-reject]").click()
  const reject = set.locator("[data-semantic-reject-confirm]")
  assert(await reject.isDisabled())
  await set.locator("[data-semantic-reason]").fill("Clarify the acceptance deadline first.")
  await reject.click()
  await starter.locator("[data-semantic-saved=rejected]").waitFor()
  assert.equal(requests().length, 1)
  assert.equal((await readContract(pool, scope)).revision, 2)

  // Try the free acceptance path on a second agreement with identical wording.
  const copy = { ...scope, contractId: randomUUID() }
  const copyUrl = address.replace(scope.contractId, copy.contractId)
  assert(await createContract(pool, copy, "Hosting proposal"))
  const { draft } = await readContract(pool, scope)
  assert.equal((await saveContract(pool, copy, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  await page.goto(copyUrl)
  await openPanelTab(page, "Checks")
  await button(page.locator(".inspector"), "Scenario checks").click()
  await library.locator("[data-scenario=silence] button").click()
  await library.getByRole("combobox", { name: "Applies to this agreement" }).selectOption("yes")
  const free = await suggest(starter, copy, copyUrl)
  await free.locator("[data-semantic-accept]").click()
  await starter.locator("[data-semantic-saved=accepted] [data-semantic-local]").waitFor()
  assert.equal((await readContract(pool, copy)).revision, 3)
  assert.equal(requests().length, 2)
  assert.equal(await starter.locator("[data-semantic-comparison]").count(), 0)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(address)
  await openPanelTab(page, "Проверки")
  await button(page.locator(".inspector"), "Опыт компании").click()
  const dialog = page.locator(".experience-dialog")
  const rule = dialog.locator("[data-semantic-review]")
  const proposal = await suggest(rule)
  await proposal.locator("[data-semantic-replay]").click()
  const projected = proposal.locator("[data-semantic-replay-preview]")
  assert.match(await projected.innerText(), /£\d+\.\d{2}/)
  await projected.locator("summary").click()
  const [instructions, input] = await projected.locator("pre").allTextContents()
  assert.doesNotMatch(instructions, /coordinated change set/)
  assert.deepEqual(JSON.parse(input).clauses.map(c => c.text), updated)
  assert.equal(requests().length, 3)
  await projected.locator("summary").click()
  await projected.locator("[data-semantic-replay-confirm]").click()
  await rule.locator("[data-semantic-saved=accepted] [data-semantic-local]").waitFor()
  await dialog.locator('[data-experience-results][data-revision="3"]').waitFor()
  const comparison = rule.locator('[data-semantic-comparison="3"] [data-semantic-change=remaining]')
  await comparison.waitFor()
  assert.deepEqual(await comparison.locator('[data-semantic-phase=before][data-revision="2"] blockquote').allTextContents(), terms)
  const after = comparison.locator('[data-semantic-phase=after][data-revision="3"]')
  assert.deepEqual(await after.locator("blockquote").allTextContents(), updated)
  assert.deepEqual(await after.locator("a").evaluateAll(items => items.map(a => a.href)),
    order.map(clause => address + "?revision=3&clause=" + clause))
  assert(!(await rule.innerText()).includes("semanticReview."))
  assert(await rule.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  const current = await readContract(pool, scope)
  assert.equal(current.revision, 3)
  assert.deepEqual(order.map(key => current.draft.clauses[key].content[0].content[0].text), updated)
  const calls = requests()
  assert.equal(calls.length, 4)
  assert.equal(calls[3].payload.instructions, instructions)
  assert.equal(calls[3].payload.input, input)
  assert((await readAiPolicy(pool, scope)).spentPence > 0)
})
