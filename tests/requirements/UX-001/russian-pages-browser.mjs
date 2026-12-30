// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { removeClause, targetTitle } from "../../../src/lib/contract.ts"
import { starterTemplates } from "../../../src/lib/starter-templates.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createProjectFolder } from "../../../src/server/project-folders.ts"
import { createProject } from "../../../src/server/projects.ts"
import { submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { chooseInsert } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

const strings = value => typeof value === "string" ? [value]
  : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []

// Every name saved by this fixture is Russian. Any English phrase left on a page is interface text or starter wording.
function englishPhrases(documentText) {
  const kept = new Set(documentText)
  const phrases = new Set()
  const consider = value => {
    const text = value?.replace(/\s+/g, " ").trim()
    if (!text || kept.has(text)) return
    // Random identifiers can contain letters that look like a hyphenated phrase.
    let remaining = text.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, " ")
    for (const wording of documentText) remaining = remaining.replaceAll(wording, " ")
    if (/[A-Za-z][a-z’]+[ -]+[A-Za-z]?[a-z’]+/.test(remaining) || /^[A-Z]?[a-z]{3,}[.…:]?$/.test(remaining.trim())) phrases.add(text)
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement
    if (parent?.closest("script, style, code, [contenteditable=true], select[name=locale], [data-command-result] > span")) continue
    consider(walker.currentNode.textContent)
  }
  for (const element of document.body.querySelectorAll("[aria-label], [title], [placeholder], [alt]")) {
    if (element.closest("[contenteditable=true]")) continue
    for (const name of ["aria-label", "title", "placeholder", "alt"]) consider(element.getAttribute(name))
  }
  return [...phrases]
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Проверка языка"))
  assert(await createProjectFolder(pool, scope, randomUUID(), null, "Входящие"))
  assert(await createContract(pool, scope, "Договор на испытания", { id: "sow", version: 1 }))
  const other = randomUUID()
  assert(await createContract(pool, { ...scope, contractId: other }, "Второй договор"))
  const { draft } = await readContract(pool, scope)
  const find = title => draft.order.find(id => targetTitle(id, draft.clauses) === title)
  const [acceptance, payment, blank] = ["Acceptance", "Fees and payment", "Dependencies"].map(find)
  const content = removeClause(draft, payment)
  for (const id of content.order.filter(id => id !== blank)) {
    content.clauses[id].content = [{ type: "paragraph", content: [{ type: "text", text: "Согласованный текст пункта." }] }]
  }
  content.clauses[acceptance].content[0].content.push({ type: "reference", attrs: { target: payment, wording: "оплата" } },
    { type: "text", text: " [[срок приёмки]]" })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: content })).status, "saved")
  const snapshot = randomUUID()
  assert(await nameContractSnapshot(pool, scope, { id: snapshot, revision: 2, name: "Снимок на проверку" }))
  assert(await submitSnapshotForReview(pool, scope, snapshot))
  assert(await setContractTag(pool, scope, "Срочно", true))
  assert(await createClauseNote(pool, scope, {
    id: randomUUID(), revision: 2, clause: acceptance, reason: "unresolved", body: "Уточнить срок приёмки.",
  }))
  for (const check of [integrityCheck.clauses, integrityCheck.starter]) {
    assert(await enqueueIntegrityRun(pool, scope, snapshot, randomUUID(), check))
    assert.equal(await processIntegrityRun(pool), true)
  }

  await page.goto(origin + "/workspace")
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", exact: true }).waitFor()

  const documentText = [...new Set([
    ...draft.order.map(id => targetTitle(id, draft.clauses)),
    ...strings(starterTemplates),
    "England and Wales", "Northern Ireland", "Scotland", "Browser Fixture Studio", "Browser Owner", "owner@example.test", "Crossclause", "React Flow",
    // The sheet prints these labels, and slash commands keep their English aliases.
    "Introduction", "Commercial agreement", "Unresolved reference", "unresolved reference",
  ])].filter(value => value.length > 2).sort((left, right) => right.length - left.length)
  const project = "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const paths = [
    "", "/ai", "/ai/usage", "/bank-details", "/clients", "/letterheads", "/members", "/notifications", "/ownership", "/profile",
    "/project-deletions", "/questions", "/reviews", "/search", "/security",
    ...["", "/clients", "/contracts/new", "/folders", "/map", "/people", "/settings", "/settings/check-deletions",
      "/settings/check-deletions/completed", "/settings/deletion-review", "/settings/discussion-review",
      "/settings/discussion-review/completed", "/templates", "/templates/project"].map(path => project + path),
    ...["", "?revision=1", "/checks?snapshot=" + snapshot, "/decisions", "/details", "/notes", "/proposals?clause=" + acceptance, "/rationale?clause=" + acceptance,
      "/settings", "/tags", "/versions", "/versions?compare=2&against=1", "/versions?undo=2", "/versions?copy=" + snapshot, "/versions?nameRevision=1", "/versions/search?revision=2",
      `/versions/${snapshot}/schedules`].map(path => contract + path),
  ]
  paths.push("/compare?" + new URLSearchParams({
    left: new URL(workspace).pathname + contract, right: new URL(workspace).pathname + project + "/contracts/" + other,
  }))
  // Search across owned organisations opens only when isolation is off.
  const isolation = await readOrganisationIsolation(pool, scope)
  if (isolation.isolated) assert.equal(await changeOrganisationIsolation(pool, scope, isolation.version, false), "saved")
  paths.push("/search/organisations")
  const problems = []
  page.on("console", message => {
    if (/MISSING_MESSAGE|FORMATTING_ERROR|INVALID_/.test(message.text())) problems.push(page.url() + " " + message.text().slice(0, 200))
  })
  for (const path of paths) {
    const response = await page.goto(workspace + path)
    if (!response.ok()) { problems.push(`${path} returned ${response.status()}`); continue }
    assert.equal(await page.locator("html").getAttribute("lang"), "ru")
    assert.equal(await page.locator("body [lang]:not([lang=ru]):not([contenteditable])").count(), 0, path)
    const editor = path.startsWith(contract + "?") || path === contract
    if (editor) await page.locator("[contenteditable]").first().waitFor()
    if (path === project + "/map") {
      await page.getByRole("link", { name: "Карта построена с помощью React Flow" }).waitFor()
      await page.locator(".graph-zoom").getByText(/^\d+%$/).waitFor()
    }
    for (const phrase of await page.evaluate(englishPhrases, documentText)) {
      problems.push(`${path.replace(scope.projectId, "…").replace(scope.contractId, "…").replace(snapshot, "…")} · ${phrase}`)
    }
  }

  await page.goto(workspace + contract)
  const sheet = page.getByRole("textbox", { name: "Текст договора", exact: true })
  await sheet.getByText("Согласованный текст пункта.").first().click()
  for (const [dialog, inserted] of [
    ["Вставить ссылку на пункт"], ["Ссылка на пункт другого договора", "Ссылка на другой договор"], ["Добавить сноску", "Сноска"],
    ["Вставить таблицу", "Таблица"], ["Объединить со следующим пунктом"], ["Поделиться договором"],
  ]) {
    if (inserted) await chooseInsert(page, inserted)
    else await button(page, dialog).first().click()
    const panel = page.getByRole("dialog", { name: dialog, exact: true })
    await panel.waitFor()
    problems.push(...(await page.evaluate(englishPhrases, documentText)).map(phrase => dialog + " · " + phrase))
    await page.keyboard.press("Escape")
    await panel.waitFor({ state: "hidden" })
  }

  await page.goto(workspace + contract + "/versions?nameRevision=1")
  await page.getByLabel("Название снимка для редакции 1", { exact: true }).fill("Первый снимок")
  await button(page, "Сохранить снимок").click()
  await page.getByText("Первый снимок", { exact: true }).first().waitFor()
  await page.goto(workspace + project + "/people")
  await page.getByLabel("Адрес электронной почты", { exact: true }).fill("reader@example.test")
  await page.getByLabel("Роль в проекте").selectOption({ label: "Читатель" })
  await button(page, "Создать приглашение").click()
  await page.getByLabel("Приглашение для reader@example.test", { exact: true }).waitFor()
  await button(page, "Отозвать").click()
  await page.getByText("Ожидающих приглашений нет.", { exact: true }).waitFor()

  assert.deepEqual(problems, [])
  assert.deepEqual((await readContract(pool, scope)).draft, content)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
