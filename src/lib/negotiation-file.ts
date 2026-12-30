// SPDX-License-Identifier: AGPL-3.0-only
import type { TextContent } from "pdfjs-dist/types/src/display/api"
import { incomingLimit } from "./negotiation.ts"

export type ReturnWarning = "tracked" | "comments" | "layout" | "unsupported"

// Use the same local worker as the page thumbnails. Read text only. Do not
// render pages, follow links, load attachments or touch the PDF's metadata.
async function readPdf(data: ArrayBuffer, warnings: Set<ReturnWarning>) {
  if (new TextDecoder().decode(data.slice(0, 5)) !== "%PDF-") throw Error("invalid")
  warnings.add("layout")
  const engine = await import("pdfjs-dist")
  const worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" })
  const port = engine.PDFWorker.create({ port: worker })
  let timeout: number | undefined
  const failed = new Promise<never>((_, reject) => {
    const abort = () => reject(Error("invalid"))
    timeout = window.setTimeout(abort, 20_000)
    worker.addEventListener("error", abort, { once: true })
  })
  async function extract() {
    const pdf = await engine.getDocument({
      data, worker: port, disableWorkerRendering: true, enableXfa: false, stopAtErrors: true,
      disableFontFace: true, useWasm: false, useWorkerFetch: false, maxImageSize: 0,
    }).promise
    if (pdf.numPages > 200) throw Error("size")
    let text = ""
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const reader = page.streamTextContent().getReader()
      const start = text.length
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        for (const item of (value as TextContent).items) {
          if (!("str" in item)) continue
          text += item.str + (item.hasEOL ? "\n" : "")
          if (text.length > incomingLimit) throw Error("size")
        }
      }
      if (!text.slice(start).trim()) warnings.add("unsupported")
      text += "\n"
      page.cleanup()
    }
    return text
  }
  try {
    return await Promise.race([extract(), failed])
  } finally {
    window.clearTimeout(timeout)
    worker.terminate()
    port.destroy()
  }
}

export async function readReturnFile(file: File): Promise<{ text: string; warnings: ReturnWarning[] }> {
  const warnings = new Set<ReturnWarning>()
  if (!file.size) throw Error("empty")
  if (file.size > 10 * 1024 * 1024) throw Error("size")
  const type = /\.(txt|pdf|docx)$/i.exec(file.name)?.[1].toLowerCase()
  if (!type) throw Error("unsupported")
  let text: string
  try {
    const bytes = await file.arrayBuffer()
    if (type === "docx") {
      const { readWord } = await import("./negotiation-file-docx.ts")
      text = await readWord(bytes, warnings)
    } else if (type === "pdf") text = await readPdf(bytes, warnings)
    else text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch (error) {
    throw Error(error instanceof Error && error.message === "size" ? "size" : "invalid")
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(text)) throw Error("invalid")
  text = text.replace(/\r\n?/g, "\n").trim()
  if (!text) throw Error("empty")
  if (text.length > incomingLimit) throw Error("size")
  return { text, warnings: [...warnings] }
}
