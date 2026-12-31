// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { alternative, journal, original, proof, reason, suggestion } from "./wording-trial-browser-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(20_000)
const origin = process.env.CROSSCLAUSE_URL
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
    await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "trial-" + label + ".png" })
  }
}
const clause = (title, text, target) => ({
  type: "doc", attrs: { title }, content: [{ type: "paragraph", content: [{
    type: "text", text, ...(target && { marks: [{ type: "dependency", attrs: { target, relationship: "obligation" } }] }),
  }] }],
})
const trial = name => page.locator(`[data-trial-${name}]`)
const panel = trial("panel")
const input = trial("input")
const role = trial("role")
const node = title => page.locator(".graph-clause").filter({ has: page.getByText(title, { exact: true }) })
const price = page.locator('[data-trial-ai="preview"]')
const answer = page.locator('[data-trial-ai="analysed"]')

async function openTrial() {
  await node("Delivery").getByRole("button").press("Enter")
  await trial("open").click()
  await input.waitFor()
  assert.equal(await input.inputValue(), original)
  assert.equal(await role.inputValue(), "supplier")
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const project = origin + "/workspace/" + organisationId + "/projects/" + scope.projectId
  const agreement = project + "/contracts/" + scope.contractId
  const row = (container, id) => container.locator(`[data-trial-key="${scope.projectId}/${scope.contractId}:${id}"]`)
  assert(await createProject(pool, scope, scope.projectId, "Brochure launch"))
  assert(await createContract(pool, scope, "Print agreement"))
  const clauses = {
    services: clause("Delivery", original),
    acceptance: clause("Customer artwork", "The customer may provide final artwork up to 15 days after signature.", "services"),
    payment: clause("Payment", "The customer pays on delivery.", "services"),
    confidentiality: clause("Print approval", proof),
  }
  assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), base: 1, draft: { order: Object.keys(clauses), clauses },
  })).revision, 2)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
  }))
  const before = await readContract(pool, scope)
  const links = (await readProjectLinkMap(pool, scope)).links
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.goto(project + "/map?contract=" + scope.contractId + "&clause=services")
  await page.locator(".graph-tools [data-trial-open]").waitFor()
  await openTrial()
  await input.fill(alternative)
  await row(trial("local"), "acceptance").waitFor()
  assert.equal(await panel.locator("del").innerText(), "20")
  assert.equal(await panel.locator("ins").innerText(), "10")
  assert.doesNotMatch(await panel.innerText(), /wordingTrial\./)
  assert.equal(await row(trial("local"), "services").getAttribute("data-trial-kind"), "loss")
  assert.equal(await row(trial("local"), "acceptance").getAttribute("data-trial-kind"), "conflict")
  assert.equal(await row(trial("local"), "payment").getAttribute("data-trial-kind"), "followUp")
  assert.equal(await row(trial("local"), "confidentiality").count(), 0)
  await page.locator('.graph-clause[data-trial-kind="root"]').getByText(alternative, { exact: true }).waitFor()
  await page.locator('.graph-clause[data-trial-kind="root"] [data-kind="loss"]').waitFor()
  await page.locator('.graph-clause[data-trial-kind="conflict"]').getByText("Customer artwork", { exact: true }).waitFor()
  await page.locator('.graph-clause[data-trial-kind="followUp"]').getByText("Payment", { exact: true }).waitFor()
  assert.equal(requests().length, 0)
  await capture("local")

  // An approval belongs to a single perspective. Changing party discards it.
  await trial("quote").click()
  await price.waitFor()
  const maximum = (await price.innerText()).match(/£\d+\.\d{2}/)?.[0]
  assert(maximum && Number(maximum.slice(1)) > 0 && (await trial("send").innerText()).includes(maximum))
  await role.selectOption("customer")
  await trial("send").waitFor({ state: "hidden" })
  assert.equal(await input.inputValue(), alternative)
  assert.equal(await row(trial("local"), "services").getAttribute("data-trial-kind"), "followUp")
  await role.selectOption("supplier")
  await trial("quote").click()
  await price.waitFor()
  const disclosed = await trial("payload").textContent()
  assert(disclosed.includes(original) && disclosed.includes(alternative) && disclosed.includes(proof))
  assert(!disclosed.includes(scope.contractId) && !disclosed.includes(scope.projectId))
  assert.equal(requests().length, 0)

  await trial("send").click()
  await answer.waitFor()
  const [request] = requests()
  assert.equal(disclosed, request.instructions + "\n\n" + request.input)
  assert.equal(JSON.parse(request.input).role, "supplier")
  const conflict = row(answer, "confidentiality")
  await conflict.waitFor()
  assert.equal(await conflict.getAttribute("data-trial-kind"), "conflict")
  const evidence = await conflict.innerText()
  for (const text of [reason, proof, alternative]) assert(evidence.includes(text))
  assert((await conflict.locator("[data-trial-suggestion]").innerText()).includes(suggestion))
  await page.locator('.graph-clause[data-trial-kind="conflict"]').getByText("Print approval", { exact: true }).waitFor()
  await conflict.locator("[data-trial-locate]").click()
  await page.locator('.graph-clause[data-chosen="true"]').getByText("Print approval", { exact: true }).waitFor()
  assert.equal(await input.inputValue(), alternative)
  await capture("model")
  await input.fill(original)
  await answer.waitFor({ state: "hidden" })
  assert.equal(await trial("suggestion").count(), 0)
  await trial("close").click()
  await panel.waitFor({ state: "hidden" })
  await page.locator(".graph-clause[data-trial-kind]").first().waitFor({ state: "detached" })

  // The editor opens the same experiment on the original text. Leaving an
  // uncommitted alternative must not enqueue an autosave or a second review.
  await page.goto(agreement + "?clause=services")
  await page.locator(".outline-item[aria-current=location]").getByText("Delivery", { exact: true }).waitFor()
  await chooseDocumentView(page, "Link map")
  await openTrial()
  await input.fill(alternative)
  await row(trial("local"), "acceptance").waitFor()
  await trial("close").click()
  await panel.waitFor({ state: "hidden" })
  await node("Delivery").getByText(original, { exact: true }).waitFor()
  await page.getByRole("button", { name: "Edit impact", exact: true }).click()
  await page.locator(".link-selected [data-trial-open]").click()
  await input.waitFor()
  assert.equal(await input.inputValue(), original)
  await input.press("Escape")
  await panel.waitFor({ state: "hidden" })
  assert.equal(requests().length, 1)
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, before.revision)
  assert.deepEqual(saved.draft, before.draft)
  assert.deepEqual((await readProjectLinkMap(pool, scope)).links, links)

  // Hold back card measurements on a fresh load. The layout alone must
  // suffice to draw both edges, even as the panel resizes the canvas.
  await page.addInitScript(() => {
    window.ResizeObserver = class extends ResizeObserver {
      observe(element, options) {
        if (!element.classList.contains("react-flow__node")) super.observe(element, options)
      }
    }
  })
  await page.goto(project + "/map?contract=" + scope.contractId + "&clause=services")
  const arrows = page.locator(".react-flow__edge .react-flow__edge-path")
  await arrows.nth(1).waitFor({ state: "attached" })
  await trial("open").click()
  await input.fill(alternative)
  await row(trial("local"), "acceptance").waitFor()
  assert.equal(await arrows.count(), 2)
  assert(await arrows.evaluateAll(lines => lines.every(line => line.getTotalLength() > 0)))
} finally {
  await browser.close()
  await pool.end()
}
