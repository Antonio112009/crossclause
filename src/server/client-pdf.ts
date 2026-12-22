// SPDX-License-Identifier: AGPL-3.0-only
import { request } from "node:http"
import { isAbsolute } from "node:path"
import { reportFailure } from "./diagnostics.ts"

export const pdfInputLimit = 8 * 1024 * 1024
export const pdfOutputLimit = 32 * 1024 * 1024
export const pdfRenderTimeout = 30_000

export function pdfRendererSocket() {
  const path = process.env.CROSSCLAUSE_PDF_SOCKET
  return path && isAbsolute(path) ? path : undefined
}

export function renderClientPdf(html: string, socketPath: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer> | null> {
  const content = Buffer.from(html)
  if (content.byteLength > pdfInputLimit || signal?.aborted) return Promise.resolve(null)
  const timeout = AbortSignal.timeout(pdfRenderTimeout)

  return new Promise(resolve => {
    function fail(error: unknown = new Error("Unexpected PDF renderer response")) {
      // A person who leaves the page cancels the request. That is not a renderer failure.
      if (!signal?.aborted) reportFailure("pdf-renderer", error)
      resolve(null)
    }
    const output = request({
      socketPath,
      method: "POST",
      path: "/render",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { "content-type": "text/html; charset=utf-8", "content-length": content.length },
    }, response => {
      response.on("error", fail)
      const length = Number(response.headers["content-length"])
      if (response.statusCode !== 200 || response.headers["content-type"] !== "application/pdf" ||
          !Number.isSafeInteger(length) || length < 10 || length > pdfOutputLimit) {
        response.destroy()
        fail()
        return
      }
      const chunks: Buffer[] = []
      let received = 0
      response.on("data", (chunk: Buffer) => {
        received += chunk.length
        if (received > length) {
          response.destroy()
          fail()
        } else chunks.push(chunk)
      })
      response.once("end", () => {
        if (received !== length) {
          fail()
          return
        }
        const document = Buffer.concat(chunks, received)
        const complete = document.subarray(0, 5).toString() === "%PDF-" &&
          document.subarray(-32).toString().trimEnd().endsWith("%%EOF")
        if (complete) resolve(new Uint8Array(document))
        else fail()
      })
    })
    output.once("error", fail)
    output.end(content)
  })
}
