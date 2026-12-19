// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useTranslations } from "next-intl"
import type { PDFDocumentProxy, PDFWorker, RenderTask } from "pdfjs-dist"
import { Button } from "@/components/ui/button"
import { fetchClientPdf } from "@/lib/client-pdf-request"
import type { ClauseId, OrderedDraft } from "@/lib/contract"
import { targetTitle } from "@/lib/contract"
import { mapDraftPages, type DraftPageMap, type PageDestination } from "@/lib/draft-page-map"

type LoadedPages = { status: "ready"; pdf: PDFDocumentProxy; mapping: DraftPageMap | null }
type PageLoad = LoadedPages | { status: "loading" | "failed" }
type Outline = NonNullable<Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>>

async function outlineDestinations(pdf: PDFDocumentProxy) {
  const outline = await pdf.getOutline()
  const destinations: PageDestination[] = []
  const pending: Outline = [...(outline ?? [])]
  for (const entry of pending) {
    pending.push(...entry.items)
    if (!entry.dest) continue
    const destination = typeof entry.dest === "string" ? await pdf.getDestination(entry.dest) : entry.dest
    const reference: unknown = destination?.[0]
    if (typeof reference === "number") {
      destinations.push({ title: entry.title, page: reference + 1 })
    } else if (reference && typeof reference === "object" && "num" in reference && "gen" in reference &&
      typeof reference.num === "number" && typeof reference.gen === "number") {
      destinations.push({ title: entry.title, page: (await pdf.getPageIndex({ num: reference.num, gen: reference.gen })) + 1 })
    }
  }
  return destinations
}

function Thumbnail({ pdf, page, visible }: { pdf: PDFDocumentProxy; page: number; visible: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const completed = useRef(false)
  const [rendered, setRendered] = useState(false)
  const [failed, setFailed] = useState(false)
  const t = useTranslations("draftPages")

  useEffect(() => {
    const target = canvas.current
    if (!visible || !target || completed.current) return
    let disposed = false
    let task: RenderTask | undefined

    const draw = () => {
      if (disposed || task) return
      void pdf.getPage(page).then(async source => {
        if (disposed) return
        const base = source.getViewport({ scale: 1 })
        const scale = Math.min(140 / base.width, 190 / base.height)
        const viewport = source.getViewport({ scale })
        target.width = Math.round(viewport.width)
        target.height = Math.round(viewport.height)
        task = source.render({ canvas: target, viewport, annotationMode: 0 })
        await task.promise
        if (!disposed) {
          completed.current = true
          setRendered(true)
        }
      }).catch(() => { if (!disposed) setFailed(true) })
    }

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect()
        draw()
      }
    }, { rootMargin: "100px" })
    observer.observe(target)
    return () => {
      disposed = true
      observer.disconnect()
      task?.cancel()
    }
  }, [pdf, page, visible])

  return <>
    <canvas ref={canvas} aria-hidden="true" className="draft-page-thumbnail" data-rendered={rendered} />
    {failed && <span className="sr-only">{t("imageUnavailable")}</span>}
  </>
}

export function DraftPageThumbnails({ href, revision, saved, active, available, unsaved, visible, selectClause }: {
  href: string; revision: number; saved: OrderedDraft; active: ClauseId; available: ClauseId[]
  unsaved: boolean; visible: boolean; selectClause: (clause: ClauseId) => void
}) {
  const t = useTranslations("draftPages")
  const [request, setRequest] = useState(() => ({ revision, saved }))
  const [load, setLoad] = useState<PageLoad>({ status: "loading" })
  const [chosen, setChosen] = useState<{ page: number; clause: ClauseId }>()
  const [focus, setFocus] = useState<number>()
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const abort = new AbortController()
    let worker: Worker | undefined
    let pdfWorker: PDFWorker | undefined
    let document: { destroy(): Promise<void> } | undefined
    const timeout = window.setTimeout(failed, 40_000)

    function dispose() {
      if (abort.signal.aborted) return
      window.clearTimeout(timeout)
      abort.abort()
      const releaseWorker = () => {
        worker?.removeEventListener("error", failed)
        worker?.terminate()
        pdfWorker?.destroy()
      }
      if (!document) {
        releaseWorker()
        return
      }
      const deadline = window.setTimeout(releaseWorker, 1000)
      void document.destroy().catch(() => undefined).finally(() => {
        window.clearTimeout(deadline)
        releaseWorker()
      })
    }

    function failed() {
      if (abort.signal.aborted) return
      dispose()
      setLoad({ status: "failed" })
    }

    void Promise.all([
      fetchClientPdf(href + "/preview/pdf?revision=" + request.revision, abort.signal, "POST").then(blob => blob.arrayBuffer()),
      import("pdfjs-dist"),
    ]).then(async ([bytes, engine]) => {
      if (abort.signal.aborted) return
      worker = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" })
      worker.addEventListener("error", failed, { once: true })
      pdfWorker = engine.PDFWorker.create({ port: worker })
      const loader = engine.getDocument({ data: bytes, worker: pdfWorker, useWasm: false, disableWorkerRendering: true })
      document = loader
      const pdf = await loader.promise
      const headings = [...clauseOutline(request.saved).values()].map(({ id: clause, number }) => ({
        clause, title: `${number}. ${targetTitle(clause, request.saved.clauses)}`,
      }))
      const destinations = await outlineDestinations(pdf).catch(() => [])
      if (abort.signal.aborted) return
      window.clearTimeout(timeout)
      setLoad({ status: "ready", pdf, mapping: mapDraftPages(headings, destinations, pdf.numPages) })
    }).catch(failed)

    return dispose
  }, [href, request])

  useEffect(() => {
    setChosen(previous => previous?.clause === active ? previous : undefined)
  }, [active])

  const selected = chosen?.clause === active ? chosen.page
    : load.status === "ready" ? load.mapping?.byClause.get(active) ?? 1 : 1

  useEffect(() => {
    if (!visible || load.status !== "ready") return
    list.current?.querySelector("[aria-current='page']")?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [load, selected, visible])

  function refresh() {
    setChosen(undefined)
    setFocus(undefined)
    setLoad({ status: "loading" })
    setRequest({ revision, saved })
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"))
    const selected = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1
    if (selected < 0) return
    let next = selected
    switch (event.key) {
      case "ArrowUp": next--; break
      case "ArrowDown": next++; break
      case "Home": next = 0; break
      case "End": next = buttons.length - 1; break
      default: return
    }
    event.preventDefault()
    buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus()
  }

  const stale = request.revision !== revision
  return <section hidden={!visible} className="draft-pages" aria-label={t("pages")}>
    <div className="draft-pages-status">
      <p>{t("revision", { revision: request.revision })}</p>
      {load.status === "loading" && <p role="status">{t("loading")}</p>}
      {load.status === "failed" && <p role="alert">{t("failed")}</p>}
      {unsaved && <p>{t("unsaved")}</p>}
      {stale && <p>{t("stale")}</p>}
      {load.status === "ready" && !load.mapping && <p>{t("jumpsUnavailable")}</p>}
      {(stale || load.status === "failed") && <Button variant="outline" size="sm" onClick={refresh}>
        {t(load.status === "failed" ? "retry" : "refresh")}
      </Button>}
    </div>
    {load.status === "ready" && <div ref={list} className="draft-page-buttons" onKeyDown={navigate}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocus(undefined) }}>
      {Array.from({ length: load.pdf.numPages }, (_, index) => {
        const page = index + 1
        const clause = load.mapping?.byPage[index]
        const target = clause && available.includes(clause) ? clause : undefined
        return <button key={page} className="draft-page-button" type="button" aria-current={page === selected ? "page" : undefined}
          tabIndex={page === (focus ?? selected) ? 0 : -1} aria-label={t(target ? "page" : "pageWithoutJump", { page })}
          onFocus={() => setFocus(page)} onClick={() => {
            setChosen({ page, clause: target ?? active })
            if (target) selectClause(target)
          }}>
          <Thumbnail pdf={load.pdf} page={page} visible={visible} />
          <span>{t("page", { page })}</span>
        </button>
      })}
    </div>}
  </section>
}
