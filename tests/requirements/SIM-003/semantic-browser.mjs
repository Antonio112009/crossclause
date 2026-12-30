// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { readAiPolicy } from "../../../src/server/ai-policy.ts"
import { readContract } from "../../../src/server/contracts.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { button, requests, withAgreement } from "./semantic-setup.mjs"
import { reading, terms } from "./semantic-fixture.mjs"

await withAgreement(["review"], async ({ page, home, order, context, scope, pool, address, preview }) => {
  async function confirm(panel, ru) {
    const count = requests().length
    const sent = await preview(panel)
    assert.equal(JSON.parse(sent.input).role, "supplier")
    assert.equal(requests().length, count)
    await panel.locator("[data-semantic-confirm]").click()
    const result = panel.locator('[data-semantic-result][data-revision="2"]')
    await result.waitFor()
    const calls = requests()
    assert.equal(calls.length, count + 1)
    assert.equal(calls.at(-1).payload.instructions, sent.instructions)
    assert.equal(calls.at(-1).payload.input, sent.input)
    const sample = reading(ru)
    const finding = result.locator('[data-semantic-coverage="partial"]')
    assert((await result.innerText()).includes(sample.summary))
    assert((await result.innerText()).includes(ru ? "Как связаны пункты" : "How the clauses interact"))
    assert(!(await panel.innerText()).includes("semanticReview."))
    for (const value of [sample.findings[0].risk, sample.findings[0].question]) {
      assert((await finding.innerText()).includes(value))
      assert(!await page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), value))
    }
    assert.deepEqual(await finding.locator("blockquote").allTextContents(), terms)
    const anchors = finding.locator("[data-semantic-evidence] a")
    assert.deepEqual(await anchors.evaluateAll(items => items.map(a => a.href)),
      order.map(clause => address + "?revision=2&clause=" + clause))
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    const [source] = await Promise.all([context.waitForEvent("page"), anchors.last().click()])
    await source.waitForURL(address + "?revision=2&clause=services")
    await source.getByText(terms[2], { exact: true }).first().waitFor({ timeout: 10_000 })
    await source.close()
  }

  await page.goto(address)
  await openPanelTab(page, "Checks")
  const launch = button(page.locator(".inspector"), "Scenario checks")
  await launch.click()
  const library = page.locator(".scenario-library")
  await library.locator("[data-scenario=silence] button").click()
  const starter = library.locator("[data-semantic-review=silence]")
  await starter.locator("[data-semantic-toggle]").click()
  assert.equal(await starter.locator("[data-semantic-strengthen]").count(), 0)
  await preview(starter)
  const side = library.getByRole("combobox", { name: "Protected party" })
  await side.selectOption("client")
  assert.equal(await starter.locator("[data-semantic-confirm]").count(), 0)
  await side.selectOption("supplier")
  await button(library, "Run this check").click()
  const local = library.locator("[data-scenario-result=silence]")
  await local.waitFor()
  const before = await local.innerText()
  assert.deepEqual(requests(), [])
  await confirm(starter, false)
  assert.equal(await local.innerText(), before)
  await page.keyboard.press("Escape")
  await library.waitFor({ state: "detached" })

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  await page.goto(address)
  await openPanelTab(page, "Проверки")
  const company = button(page.locator(".inspector"), "Опыт компании")
  await company.click()
  const dialog = page.locator(".experience-dialog")
  const rule = dialog.locator("[data-semantic-review]")
  await rule.locator("[data-semantic-toggle]").click()
  await page.setViewportSize({ width: 900, height: 1024 })
  await preview(rule)
  await rule.locator("[data-semantic-depth]").selectOption("medium")
  assert.equal(await rule.locator("[data-semantic-confirm]").count(), 0)
  await confirm(rule, true)
  assert(await dialog.locator(".experience-body").evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "detached" })
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert((await readAiPolicy(pool, scope)).spentPence > 0)
  assert.equal(requests().length, 2)
})
