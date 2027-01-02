// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { revokeProjectAccess, listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    organisationId: new URL(owner.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Private chat project"))
  const project = owner.url() + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { email: "editor@example.test", name: "Synthetic Chat Editor", role: "editor", password }
  const viewer = { email: "reader@example.test", name: "Synthetic Chat Reader", role: "reader", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  await registerColleague(owner, reader, viewer)
  await enrolFirstSession(reader, { origin, ...viewer })
  assert(await createContract(pool, scope, "Synthetic chat agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [delivery, acceptance, milestones] = draft.order
  const prompt = "Show the saved clause about the delivery date"
  const firstText = "The parties confirm a five-day delivery period."
  const newerText = "The parties confirm a seven-day delivery period."
  draft.clauses[acceptance].content[0].content = [
    { type: "text", text: "The client confirms acceptance by written notice. ".repeat(120) },
  ]
  draft.clauses[delivery].content[0].content = [
    { type: "text", text: firstText }, { type: "reference", attrs: { target: acceptance } },
  ]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  draft.clauses[delivery].content[0].content[0].text = newerText
  assert.equal((await saveContract(pool, scope, { base: 2, requestId: randomUUID(), draft })).status, "saved")

  const contract = project + "/contracts/" + scope.contractId
  await editor.goto(contract)
  const toolbar = editor.locator(".document-actions")
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  const chat = editor.getByRole("region", { name: "Chat", exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const starters = chat.getByRole("group", { name: "Local assistant" })
  const quoteClause = starters.getByRole("button", { name: "Show this clause", exact: true })
  const showLinks = starters.getByRole("button", { name: "Show links from this clause", exact: true })
  const attachClause = chat.getByRole("button", { name: /^Attach clause /i })
  const removeClause = chat.getByRole("button", { name: "Remove attached clause", exact: true })
  await starters.getByRole("button", { name: "Show the integrity checks" }).waitFor()
  assert.equal(await quoteClause.count(), 0)
  assert.equal(await showLinks.count(), 0)
  await attachClause.click()
  await removeClause.waitFor()
  await quoteClause.waitFor()
  await showLinks.click()
  assert.equal(await composer.inputValue(), "Show links from this clause")
  assert(await composer.evaluate(field => document.activeElement === field))
  assert.equal(await chat.getByRole("listitem").count(), 0)
  assert.equal(await starters.count(), 0)
  await chat.getByRole("button", { name: "Send message", exact: true }).click()
  await chat.getByText("The saved clause links to these passages.", { exact: true }).waitFor()
  assert.equal(await removeClause.count(), 0)
  await composer.fill("Keep this question unsent while checking the source.")
  await chat.getByRole("button", { name: /Revision 3$/ }).click()
  await editor.setViewportSize({ width: 834, height: 1112 })
  await openPanelTab(editor, "Chat")
  assert.equal(await composer.inputValue(), "Keep this question unsent while checking the source.")
  await attachClause.click()
  await removeClause.waitFor()
  await chat.getByRole("button", { name: "New conversation", exact: true }).click()
  await chat.getByLabel("Conversation name", { exact: true }).fill("Agreement notes")
  await chat.getByRole("button", { name: "Start conversation", exact: true }).click()
  const picker = chat.getByRole("combobox", { name: "Conversation", exact: true })
  await picker.locator("option:checked").filter({ hasText: "Agreement notes" }).waitFor({ state: "attached" })
  assert.equal(await composer.inputValue(), "")
  assert.equal(await removeClause.count(), 0)
  await picker.selectOption({ label: "Agreement conversation" })
  assert.equal(await composer.inputValue(), "Keep this question unsent while checking the source.")
  await removeClause.waitFor()
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  assert.equal(await chat.getByText("The saved clause links to these passages.", { exact: true }).count(), 0)
  await editor.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  await chat.getByText("The saved clause links to these passages.", { exact: true }).waitFor()
  assert.equal(await composer.inputValue(), "Keep this question unsent while checking the source.")
  await editor.reload()
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  await chat.getByText("The saved clause links to these passages.", { exact: true }).waitFor()

  const endpoint = contract + "/chat"
  const request = (page, input, url = endpoint) => page.request.post(url, { data: input, headers: { origin } })
  const open = await request(editor, { action: "open" })
  assert.equal(open.status(), 200)
  assert.equal(open.headers()["cache-control"], "private, no-store")
  const opened = await open.json()
  const [primary] = opened
  const activity = { action: "activity", scope: "project", conversation: primary.id, revision: 3 }
  const summary = await request(editor, activity)
  assert.equal(summary.status(), 200)
  assert.deepEqual((await summary.json()).items.map(item => item.revision), [3])
  assert.equal((await request(editor, { ...activity, revision: 2 })).status(), 404)
  for (const page of [reader, owner]) assert.equal((await request(page, activity)).status(), 404)
  assert.equal(primary.isDefault, true)
  assert.equal(primary.messages.length, 2)
  assert.deepEqual(await (await request(editor, { action: "open" })).json(), opened)
  assert.equal((await request(reader, { action: "open" })).status(), 404)
  assert.equal((await editor.request.post(endpoint, { data: { action: "open" }, headers: { origin: "https://unrelated.example.test" } })).status(), 404)
  assert.equal((await request(editor, { action: "open" }, endpoint.replace(scope.projectId, randomUUID()))).status(), 404)

  const [ownerSession] = await (await request(owner, { action: "open" })).json()
  assert.notEqual(ownerSession.id, primary.id)
  const input = { action: "send", text: prompt, id: randomUUID(), conversation: primary.id, revision: 2, clause: delivery }
  assert.equal((await request(owner, input)).status(), 404)
  const sent = await Promise.all([request(editor, input), request(editor, input)])
  for (const response of sent) {
    assert.equal(response.status(), 200)
    const result = await response.json()
    assert.equal(result.messages.length, 4)
    assert.equal(result.messages[2].text, prompt)
    assert(result.messages[3].text.includes(firstText))
    assert(!result.messages[3].text.includes(newerText))
    assert.deepEqual(result.messages[3].passages.map(passage => [passage.revision, passage.clause]), [[2, delivery]])
  }
  assert.equal((await request(editor, { ...input, revision: 3 })).status(), 404)
  const citationRequest = { action: "citation", id: input.id, conversation: primary.id, index: 0, quoteHead: 3 }
  assert.equal((await request(editor, citationRequest)).status(), 200)
  assert.equal((await request(owner, citationRequest)).status(), 404)
  assert.equal((await request(reader, citationRequest)).status(), 404)
  const links = await request(editor, { ...input, id: randomUUID(), text: "Show links from this clause" })
  const references = (await links.json()).messages.at(-1).passages
  assert.deepEqual(references.map(passage => [passage.revision, passage.clause]), [[2, acceptance]])

  const creation = { action: "start", name: "Payment discussion", id: randomUUID() }
  assert.equal((await request(reader, creation)).status(), 404)
  const session = await (await request(editor, creation)).json()
  assert.equal(session.isDefault, false)
  assert.deepEqual(session.messages, [])
  assert.deepEqual(await (await request(editor, creation)).json(), session)
  const review = await request(editor, {
    ...input, id: randomUUID(), conversation: session.id, text: "Покажи результаты проверки",
  })
  assert.match((await review.json()).messages.at(-1).text, /Проверка сохранённой редакции/)
  const [first, extra, second] = await (await request(editor, { action: "open" })).json()
  assert.equal(first.messages.length, 6)
  assert.equal(extra.name, "Agreement notes")
  assert.equal(extra.messages.length, 0)
  assert.equal(second.messages.length, 2)
  const numbered = await request(editor, { ...input, id: randomUUID(), text: "Show clause 2" })
  const quoted = (await numbered.json()).messages.at(-1)
  assert(quoted.text.includes("The client confirms acceptance by written notice."))
  assert(quoted.text.endsWith("Open the link to read the complete saved clause."))
  assert.deepEqual(quoted.passages.map(passage => [passage.revision, passage.clause]), [[2, acceptance]])
  const missing = await request(editor, { ...input, id: randomUUID(), text: "Show clause 99" })
  const missingReply = (await missing.json()).messages.at(-1)
  assert.equal(missingReply.text, "That clause number is absent from the saved revision.")
  assert.deepEqual(missingReply.passages, [])

  // The second clause becomes 1.1. Its target is now 2, and the saved flat revision still has its own 2.
  draft.clauses[acceptance].attrs.parent = delivery
  draft.clauses[acceptance].content[0].content.push({ type: "reference", attrs: { target: milestones } })
  draft.clauses[milestones].content[0].content = [{ type: "text", text: "The first milestone falls in June." }]
  assert.equal((await saveContract(pool, scope, { base: 3, requestId: randomUUID(), draft })).status, "saved")
  async function ask(text, revision = 4, clause = delivery) {
    const response = await request(editor, { ...input, text, revision, clause, id: randomUUID() })
    assert.equal(response.status(), 200)
    return (await response.json()).messages.at(-1)
  }
  const root = await ask("Show clause 2", 4, acceptance)
  assert.match(root.text, /The first milestone falls in June/)
  assert.deepEqual(root.passages, [{ clause: milestones, revision: 4, label: "2. Milestones" }])
  assert.deepEqual((await ask("Show clause #2")).passages, root.passages)
  const nested = await ask("Покажи пункт 1.1")
  assert.match(nested.text, /The client confirms acceptance by written notice/)
  assert.deepEqual(nested.passages, [{ clause: acceptance, revision: 4, label: "1.1. Scope and deliverables" }])
  assert.deepEqual((await ask("Покажи пункт № 1.1")).passages, nested.passages)
  assert.deepEqual((await ask("Покажи ссылки из пункта 1.1")).passages, root.passages)
  assert.deepEqual((await ask("Show clause 1.10")).passages, [])
  assert.deepEqual((await ask("Show clause 2", 3)).passages.map(item => item.clause), [acceptance])
  delete draft.clauses[acceptance].attrs.parent
  assert.equal((await saveContract(pool, scope, { base: 4, requestId: randomUUID(), draft })).status, "saved")
  await editor.reload()
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  const citation = chat.getByRole("button", { name: "1.1. Scope and deliverables · Revision 4", exact: true })
  await citation.nth(1).waitFor()
  const find = chat.getByRole("searchbox")
  const search = chat.getByRole("button", { name: "Search this conversation", exact: true })
  await search.click()
  await find.fill("§ 1.10")
  assert.equal(await chat.getByRole("listitem").count(), 0)
  await find.fill("§ 1")
  assert.equal(await citation.count(), 0, "the parent must not match its children")
  for (const term of ["Clause 1.1", "пункт № 1.1", "1.1. Scope and deliverables · Revision 4"]) {
    await find.fill(term)
    assert.equal(await citation.count(), 2)
    assert.equal(await chat.locator("[data-search-citation]").count(), 2)
  }
  await find.fill("§ 1.1")
  await find.press("Enter")
  assert(await citation.first().evaluate(node => node === document.activeElement))
  const [historical] = await Promise.all([editor.context().waitForEvent("page"), citation.first().click()])
  await historical.waitForURL(contract + "?revision=4&clause=" + acceptance)
  await historical.close()
  await picker.selectOption({ label: "Payment discussion" })
  assert.equal(await find.count(), 0)
  await search.click()
  await find.fill("§ 1.1")
  await chat.getByText("No matching exchanges.").waitFor()

  // A saved pin must never win over an explicit number, even if it cannot be resolved.
  assert.deepEqual((await ask("Show #2")).passages, root.passages)
  assert.deepEqual((await ask("Read #2.", 3)).passages.map(p => [p.clause, p.revision]), [[acceptance, 3]])
  assert.deepEqual((await ask("Покажи № 1.1")).passages, nested.passages)
  assert.deepEqual((await ask("Покажи ссылки из § 1.1")).passages, root.passages)
  assert.deepEqual((await ask("Show links from clause §1.1?")).passages, root.passages)
  assert.deepEqual((await ask("Покажи №99")).passages, [])
  for (const query of ["Show clause 2a", "Read #1..1", "Show §", "Show clauses 2 and 1", "Show links from #2–3",
    "Покажи пункт 1.1а", "Покажи ссылки из § 1 и № 2"]) {
    const reply = await ask(query)
    assert.deepEqual(reply.passages, [], query)
    assert.match(reply.text, query.startsWith("Покажи") ? /один номер/ : /one clause number/)
  }
  assert.deepEqual((await ask("Show this clause.")).passages.map(p => p.clause), [delivery])
  assert.deepEqual((await ask("Show clause 2 of the agreement")).passages, root.passages)

  const checked = await ask("Check clause 2", 4, acceptance)
  assert.deepEqual(checked.passages, root.passages)
  assert.match(checked.text, /Clause 2 · Structural check · 0/)
  assert.doesNotMatch(checked.text, /Dependencies|Empty clause/)
  assert.deepEqual((await ask("Check clause #2", 3)).passages.map(p => [p.clause, p.revision]), [[acceptance, 3]])
  const checkedNested = await ask("Проверь пункт № 1.1")
  assert.deepEqual(checkedNested.passages, nested.passages)
  assert.match(checkedNested.text, /Пункт 1\.1 · Структурная проверка · 0/)
  assert.deepEqual((await ask("Check § 2 and clause 1.1")).passages, [...root.passages, ...nested.passages])
  assert.deepEqual((await ask("Check clauses 2 and 99")).passages, [])
  assert.deepEqual((await ask("Check this clause", 4, acceptance)).passages, nested.passages)
  const empty = await ask("Проверь пункт 4", 5)
  assert.match(empty.text, /4\. Dependencies · Пустой пункт/)
  assert.equal(empty.passages.length, 1)
  const batch = { ...input, id: randomUUID(), text: "Check these clauses", revision: 5, quoteHead: 5,
    clause: undefined, clauses: [draft.order[3], acceptance] }
  const requested = await request(editor, batch)
  assert.equal(requested.status(), 200)
  const answered = await requested.json()
  const last = answered.messages.at(-1)
  assert.match(last.text, /Clauses 4, 2 · Structural check · 1/)
  assert.deepEqual(last.passages.map(p => [p.clause, p.selection]), batch.clauses.map(id => [id, true]))
  assert.deepEqual(await (await request(editor, batch)).json(), answered)
  assert.equal((await request(editor, { ...batch, clauses: batch.clauses.toReversed() })).status(), 404)
  const source = await request(editor, { ...citationRequest, id: batch.id, index: 1, quoteHead: 5 })
  assert.equal((await source.json()).clause, acceptance)

  assert.deepEqual((await (await request(owner, { action: "open" })).json())[0].messages, [])
  await owner.goto(origin + "/workspace")
  await chooseLanguage(owner, "ru")
  await owner.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await owner.goto(contract)
  await owner.locator(".document-actions").getByRole("button", { name: "Чат", exact: true }).click()
  const russian = owner.getByRole("region", { name: "Чат", exact: true })
  const integrityCheck = russian.getByRole("button", { name: "Покажи результаты проверки", exact: true })
  await integrityCheck.waitFor()
  assert.equal(await russian.getByRole("button", { name: "Покажи этот пункт", exact: true }).count(), 0)
  assert.equal(await russian.getByRole("button", { name: "Покажи ссылки из этого пункта", exact: true }).count(), 0)
  await integrityCheck.click()
  assert.equal(await russian.getByRole("textbox").inputValue(), "Покажи результаты проверки")
  await russian.getByRole("button", { name: "Отправить сообщение" }).click()
  const result = russian.getByText(/Проверка сохранённой редакции/)
  assert.match(await result.innerText(), /4\. Dependencies · Пустой пункт/)
  assert.doesNotMatch(await result.innerText(), /Empty clause/)
  await russian.getByRole("button", { name: "Поиск в беседе" }).click()
  const lookup = russian.getByRole("searchbox")
  await lookup.fill("Редакция 5")
  await russian.getByRole("button", { name: /Dependencies · Редакция 5/ }).waitFor()
  await lookup.fill("Редакция 4")
  await russian.getByText("Совпадений в беседе нет.").waitFor()

  const targets = Array.from({ length: 9 }, () => "clause-" + randomUUID())
  for (const [i, id] of targets.entries()) {
    draft.order.push(id)
    draft.clauses[id] = { type: "doc", attrs: { title: "Deadline " + (i + 1) },
      content: [{ type: "paragraph", content: [{ type: "text", text: "Delivery window " + (i + 1) }] }] }
  }
  draft.clauses[delivery].content[0].content = [targets[0], "clause-" + randomUUID(), ...targets]
    .map(target => ({ type: "reference", attrs: { target } }))
  assert.equal((await saveContract(pool, scope, { base: 5, requestId: randomUUID(), draft })).status, "saved")
  const many = { ...input, id: randomUUID(), text: "Show links from #1", revision: 6, quoteHead: 6 }
  const saved = await (await request(editor, many)).json()
  const reply = saved.messages.at(-1)
  assert.match(reply.text, /8 of 9/)
  assert.deepEqual(reply.passages.map(p => p.clause), [...targets.slice(0, 8), delivery])
  assert.deepEqual(await (await request(editor, many)).json(), saved)
  assert.match((await ask("Покажи ссылки из пункта 1", 6)).text, /8 из 9/)
  await editor.reload()
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  const allLinks = chat.getByRole("button", { name: /All links · Revision 6$/ })
  await composer.fill("Which deadline comes first?")
  await allLinks.click()
  const inspector = editor.getByRole("complementary", { name: "Reference inspector" })
  await inspector.locator(".passage .inline-reference").last().click()
  await inspector.getByText("Delivery window 9", { exact: true }).waitFor()
  await openPanelTab(editor, "Chat")
  assert.equal(await composer.inputValue(), "Which deadline comes first?")

  // If the source refers to itself it already has a button. Keep a single citation for it.
  draft.clauses[delivery].content[0].content[0].attrs.target = delivery
  draft.order.push(draft.order.shift())
  assert.equal((await saveContract(pool, scope, { base: 6, requestId: randomUUID(), draft })).status, "saved")
  const self = await ask("Show links from this clause", 7)
  assert.match(self.text, /8 of 10/)
  assert.deepEqual(self.passages.map(p => p.clause), [delivery, ...targets.slice(0, 7)])
  assert.match(self.passages[0].label, /All links$/)
  await editor.reload()
  await toolbar.getByRole("button", { name: "Chat", exact: true }).click()
  const [original] = await Promise.all([editor.context().waitForEvent("page"), allLinks.click()])
  await original.waitForURL(contract + "?revision=6&clause=" + delivery)
  await original.getByTestId("canvas").locator('[data-reference="' + targets[8] + '"]').waitFor()
  await original.close()
  const reuseSource = { ...citationRequest, id: many.id, index: 8, quoteHead: 7 }
  const reused = await (await request(editor, reuseSource)).json()
  assert.deepEqual([reused.clause, reused.number, reused.revision], [delivery, "1", 6])
  const grant = (await listProjectAccess(pool, scope)).find(item => item.email === colleague.email)
  assert(grant)
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  assert.equal((await request(editor, creation)).status(), 404)
  assert.equal((await request(editor, { ...creation, id: randomUUID() })).status(), 404)
  assert.equal((await request(editor, { ...citationRequest, quoteHead: 5 })).status(), 404)
  assert.equal((await request(editor, reuseSource)).status(), 404)
  assert.equal((await request(editor, { action: "open" })).status(), 404)
  assert.equal((await request(editor, input)).status(), 404)
  await chat.waitFor({ state: "hidden" })
} finally {
  await Promise.all([browser.close(), pool.end()])
}
