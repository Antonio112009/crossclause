// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import assert from "node:assert/strict"
import { activityScope, localLookup } from "../../../src/lib/chat-activity.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("AST-005 explicit open questions requests stay distinct from recent saves and ordinary questions", () => {
  for (const question of ["Which questions are still open in this project?", "Что осталось решить в нашем проекте?"]) {
    assert.deepEqual(localLookup(question), { action: "questions", scope: "project" })
  }
  for (const question of ["Show open questions across the organisation", "Какие вопросы ещё открыты в организации?"]) {
    assert.deepEqual(localLookup(question), { action: "questions", scope: "organisation" })
  }
  assert.deepEqual(localLookup("Что изменилось в проекте?"), { action: "activity", scope: "project" })
  for (const question of ["Open questions", "Don't show open questions in this project", "«Открытые вопросы в проекте»",
    "Which questions are still open in this project about payment?", "Кто задавал вопросы в организации?"]) {
    assert.equal(localLookup(question), undefined)
  }
})

test("AST-005 only explicit activity requests select a wider local scope", () => {
  for (const question of ["What changed in this project?", "Show project activity", "Что изменилось в проекте?"]) {
    assert.equal(activityScope(question), "project")
  }
  for (const question of ["What has changed across our organisation?", "Recent organization activity", "Покажи изменения в организации"]) {
    assert.equal(activityScope(question), "organisation")
  }
  for (const text of ["Project", "Do not show project activity", "Quote ‘What changed in this project?’",
    "What changed in this project since Friday?", "Не показывай изменения в проекте", "Что изменилось в пункте 3?"]) {
    assert.equal(activityScope(text), undefined)
  }
})

test("AST-005 private local conversations preserve exact revisions, session boundaries and retry identity", () =>
  runBrowserFixture("tests/requirements/AST-005/local-conversations-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
