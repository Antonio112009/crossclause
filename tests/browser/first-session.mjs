// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac } from "node:crypto"

function currentCode(key) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const bits = [...key.toUpperCase().replace(/=+$/, "")]
    .map(char => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("")
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac("sha1", secret).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0")
}

export async function enrolFirstSession(page, { origin, email, password, destination }) {
  const field = name => page.getByLabel(name, { exact: true })
  const button = name => page.getByRole("button", { name, exact: true })
  const startupFailures = new Set()
  function record(message) {
    if (startupFailures.size < 8) startupFailures.add(message)
  }
  function failedResponse(response) {
    if (response.request().resourceType() === "script" && !response.ok()) {
      record(`Script ${new URL(response.url()).pathname} returned ${response.status()}.`)
    }
  }
  function failedRequest(request) {
    if (request.resourceType() === "script") {
      record(`Script ${new URL(request.url()).pathname} failed: ${request.failure()?.errorText}.`)
    }
  }
  function pageError(error) {
    record(`${error.name}: ${error.message.slice(0, 200)}`)
  }
  page.on("response", failedResponse)
  page.on("requestfailed", failedRequest)
  page.on("pageerror", pageError)
  try {
    await page.goto(destination ?? origin + "/sign-in")
    await field("Email").fill(email)
    await field("Password").fill(password)
  } catch (error) {
    if (!startupFailures.size) throw error
    throw new Error(["The sign-in form did not become ready.", ...startupFailures].join("\n"), { cause: error })
  } finally {
    page.off("response", failedResponse)
    page.off("requestfailed", failedRequest)
    page.off("pageerror", pageError)
  }
  await button("Sign in").click()
  await page.waitForURL(url => url.pathname === "/sign-in/second-factor")
  await field("Password").fill(password)
  await button("Continue").click()
  const key = await page.getByTestId("authenticator-key").innerText()
  const recoveryCode = await page.getByTestId("recovery-codes").locator("code").first().innerText()
  await field("Authenticator code").fill(currentCode(key))
  await button("Confirm and continue").click()
  await page.waitForURL(destination ?? "**/workspace")
  return recoveryCode
}
