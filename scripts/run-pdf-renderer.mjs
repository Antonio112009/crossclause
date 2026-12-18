// SPDX-License-Identifier: AGPL-3.0-only
import { chmod, lstat, unlink } from "node:fs/promises"
import { createServer } from "node:http"
import { createConnection } from "node:net"
import { chromium } from "playwright"
import { pdfInputLimit, pdfOutputLimit, pdfRendererSocket, pdfRenderTimeout } from "../src/server/client-pdf.ts"

const socket = pdfRendererSocket()
if (!socket) throw Error("Set CROSSCLAUSE_PDF_SOCKET to an absolute path in the renderer's private socket directory.")

let busy = false
const server = createServer({ headersTimeout: 5_000, requestTimeout: 8_000 }, async (request, response) => {
  const length = Number(request.headers["content-length"])
  if (request.method !== "POST" || request.url !== "/render" || request.headers["content-type"] !== "text/html; charset=utf-8") {
    response.writeHead(404, { connection: "close" }).end()
    return
  }
  if (!Number.isSafeInteger(length) || length < 1 || length > pdfInputLimit) {
    response.writeHead(413, { connection: "close" }).end()
    return
  }
  if (busy) {
    response.writeHead(503, { connection: "close" }).end()
    return
  }

  busy = true
  try {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const html = Buffer.concat(chunks)
    if (response.destroyed) return
    if (!request.complete || html.length !== length) {
      response.writeHead(400, { connection: "close" }).end()
      return
    }
    const pdf = await render(html.toString("utf8"))
    if (pdf.length > pdfOutputLimit) {
      response.writeHead(503, { connection: "close" }).end()
      return
    }
    response.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length }).end(pdf)
  } catch {
    if (!response.destroyed) response.writeHead(503, { connection: "close" }).end()
  } finally {
    busy = false
  }
})

async function render(html) {
  const browser = await chromium.launch({ chromiumSandbox: true, timeout: 7_000 })
  const timer = setTimeout(() => void browser.close().catch(() => undefined), pdfRenderTimeout - 8_000)
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" })
    await context.route("**/*", route => route.abort())
    const page = await context.newPage()
    await page.setContent(html, { waitUntil: "load", timeout: 8_000 })
    await page.evaluate(() => document.fonts.ready)
    return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}

async function removeStaleSocket() {
  const state = await lstat(socket).catch(error => {
    if (error.code !== "ENOENT") throw error
    return null
  })
  if (!state) return
  if (!state.isSocket()) throw Error("The configured PDF socket path points to an existing file.")
  const stale = await new Promise(resolve => {
    const client = createConnection(socket)
    client.setTimeout(1_000, () => { resolve(false); client.destroy() })
    client.once("connect", () => { resolve(false); client.end() })
    client.once("error", error => resolve(error.code === "ECONNREFUSED"))
  })
  if (!stale) throw Error("Another process is using the configured PDF socket.")
  await unlink(socket)
}

await removeStaleSocket()
await new Promise((resolve, reject) => {
  server.once("error", reject)
  server.listen(socket, () => {
    server.off("error", reject)
    resolve()
  })
})
await chmod(socket, 0o660)
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close())
