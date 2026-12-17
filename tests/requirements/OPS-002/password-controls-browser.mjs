// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

try {
  const owner = await browser.newPage()
  const guest = await browser.newPage()
  for (const page of [owner, guest]) page.setDefaultTimeout(7500)
  await owner.goto(origin + "/sign-in")
  const ownerPassword = field(owner, "Password")
  assert.equal(await ownerPassword.getAttribute("type"), "password")
  await field(owner, "Email").fill("owner@example.test")
  await ownerPassword.fill("Incorrect!1")
  await button(owner, "Show password").press("Enter")
  assert.equal(await ownerPassword.getAttribute("type"), "text")
  await button(owner, "Hide password").click()
  assert.equal(await ownerPassword.getAttribute("type"), "password")
  await button(owner, "Show password").click()
  await button(owner, "Sign in").click()
  await owner.getByRole("alert").filter({ hasText: "Sign-in failed." }).waitFor()
  assert.equal(await ownerPassword.getAttribute("type"), "password")

  await ownerPassword.fill(password)
  await button(owner, "Sign in").click()
  await owner.waitForURL(/\/sign-in\/second-factor/)
  await button(owner, "Show password").click()
  assert.equal(await ownerPassword.getAttribute("type"), "text")
  await button(owner, "Cancel setup").click()
  await owner.waitForURL(origin + "/sign-in")
  assert.equal(await ownerPassword.getAttribute("type"), "password")
  assert.equal(await ownerPassword.inputValue(), "")

  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  const workspace = owner.url()
  await owner.goto(origin + "/sign-in?next=%2Fworkspace")
  await owner.waitForURL(workspace)
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await field(owner, "Project name").fill("Synthetic password controls")
  await button(owner, "Create project").click()
  await owner.waitForURL(/\/projects\/[a-f0-9-]+$/)
  await owner.goto(owner.url() + "/people")
  const email = "reader@example.test"
  await guest.goto(await createInvitationLink(owner, { email, role: "reader" }))
  await field(guest, "Invited email address").fill(email)
  await field(guest, "Name").fill("Synthetic Reader")
  const newPassword = field(guest, "New password")
  const checklist = guest.getByRole("list", { name: "Password requirements" })
  await newPassword.fill("abcdefghij")
  await checklist.getByText("Uppercase letter · Required", { exact: true }).waitFor()
  await button(guest, "Create account and accept").click()
  await guest.getByRole("alert").filter({ hasText: "Use 10–128 characters" }).waitFor()
  assert.equal(await field(guest, "Invited email address").inputValue(), email)
  assert.equal(await field(guest, "Name").inputValue(), "Synthetic Reader")
  await newPassword.fill("A1!bcdefgh")
  assert.equal(await checklist.getByRole("listitem").filter({ hasText: /· Met$/ }).count(), 5)
  await button(guest, "Create account and accept").click()
  await guest.waitForURL(origin + "/sign-in")
} finally {
  await browser.close()
}
