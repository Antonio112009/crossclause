// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { ArrowLeft, ArrowUpRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { LinkExplorer } from "@/components/link-explorer"
import { Button, buttonVariants } from "@/components/ui/button"
import type { ClauseId, OrderedDraft } from "@/lib/contract"
import { nodeKey, withWorkingDraft, type NodeKey, type ProjectMap } from "@/lib/project-link-map"

const none: ProjectMap = { contracts: [], links: [], unresolved: [] }

/** Reads links with other contracts again after each save and on focus, because access to them can end. */
function useProjectMap(href: string | undefined, revision: number | undefined, version: number) {
  const [state, setState] = useState<{ map: ProjectMap; failed: boolean }>({ map: none, failed: false })
  useEffect(() => {
    if (!href) return
    let request: AbortController | undefined
    async function refresh() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      try {
        const response = await fetch(href!, { cache: "no-store", redirect: "error", signal: controller.signal })
        if (!response.ok) throw Error()
        const map = await response.json() as ProjectMap
        if (!controller.signal.aborted) setState({ map, failed: false })
      } catch {
        if (!controller.signal.aborted) setState({ map: none, failed: true })
      }
    }
    void refresh()
    const focused = () => void refresh()
    window.addEventListener("focus", focused)
    return () => {
      window.removeEventListener("focus", focused)
      request?.abort()
    }
  }, [href, revision, version])
  return state
}

export function ClauseLinkMap({ draft, title, start, stored, open, discuss, close, compare }: {
  draft: OrderedDraft
  title: string
  start: ClauseId
  compare?: boolean
  /** A working draft also shows its links with other contracts. */
  stored?: { id: string; href: string; data: string; revision: number }
  discuss?: (clause: ClauseId) => void
  open: (clause: ClauseId) => void
  close: () => void
}) {
  const t = useTranslations("linkMap")
  const actionText = useTranslations("editorActions")
  const titleId = useId()
  const [version, setVersion] = useState(0)
  const { map: saved, failed } = useProjectMap(stored?.data, stored?.revision, version)
  const own = stored?.id ?? "draft"
  const map = useMemo(() => withWorkingDraft(saved, { id: own, title, href: "", draft }), [saved, own, title, draft])

  function header(current: NodeKey | undefined) {
    const [id, clause] = current?.split(":") ?? []
    const [project, contract] = id?.split("/") ?? []
    const params = new URLSearchParams({ contract, clause })
    if (project && !own.startsWith(project + "/")) params.set("sourceProject", project)
    return <header className="link-map-header">
      <Button size="sm" variant="outline" onClick={close}><ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("close")}</Button>
      <h2 id={titleId}>{t("title")}</h2>
      {stored && <a className={buttonVariants({ size: "sm", variant: "ghost" })} href={current ? `${stored.href}?${params}` : stored.href}
        target="_blank" rel="noreferrer">{t("wholeProject")}<ArrowUpRight data-icon="inline-end" aria-hidden="true" /></a>}
    </header>
  }
  // Initialise the trial only after the server has confirmed access to the current clause.
  if (compare && stored && saved === none && !failed) return <section className="link-map" aria-labelledby={titleId}>
    {header(undefined)}
    <p className="link-map-empty" role="status">{actionText("loadingMap")}</p>
  </section>
  const first = nodeKey(own, start)
  const trial = compare && map.contracts[0]?.canTrial && map.contracts[0].nodes.some(node => node.key === first && node.text)
  return <section className="link-map" aria-labelledby={titleId}>
    <LinkExplorer header={header} map={map} own={own} listed={map.contracts.slice(0, 1)} start={first} compare={trial} focusStart
      refresh={() => setVersion(n => n + 1)}
      discuss={discuss && (key => discuss(key.slice(own.length + 1) as ClauseId))}
      note={(failed || (compare && !trial)) && <p role="status" className="link-map-empty">
        {failed ? t("othersUnavailable") : actionText("comparisonUnavailable")}
      </p>}
      open={(key, title) => key.startsWith(own + ":")
        ? <Button size="sm" variant="outline" aria-label={t("openNamed", { title })} onClick={() => open(key.slice(own.length + 1) as ClauseId)}>{t("open")}</Button>
        : <a className={buttonVariants({ size: "sm", variant: "outline" })} aria-label={t("openNewTab", { title })} target="_blank" rel="noreferrer"
          href={map.contracts.flatMap(contract => contract.nodes).find(node => node.key === key)?.href}>{t("open")}</a>} />
  </section>
}
