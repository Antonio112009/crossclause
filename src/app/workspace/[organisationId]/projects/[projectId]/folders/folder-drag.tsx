// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { createContext, useContext, useEffect, useId, useState, type ComponentProps, type DragEvent, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { ChevronRight, GripVertical } from "lucide-react"
import Link from "next/link"
import { Button } from "@/components/ui/button"

const contractTransfer = "application/x-crossclause-contract"
type Drop = { contract: string; folder: string }
const FolderDrag = createContext<{ drop: Drop | null; select: (drop: Drop) => void } | null>(null)

export function FolderDragProvider({ children }: { children: ReactNode }) {
  const [drop, select] = useState<Drop | null>(null)
  return <FolderDrag.Provider value={{ drop, select }}>{children}</FolderDrag.Provider>
}

export function useContractDrop(contract: string) {
  const state = useContext(FolderDrag)
  return state?.drop?.contract === contract ? state.drop : null
}

export function ContractDragHandle({ contract }: { contract: string }) {
  const t = useTranslations("folderMove")
  return <span className="folder-drag-handle" draggable title={t("drag")} aria-hidden="true"
    onDragStart={event => {
      event.dataTransfer.effectAllowed = "move"
      event.dataTransfer.setData(contractTransfer, contract)
    }}><GripVertical size={17} /></span>
}

export function FolderDropLink({ folder, canMove, ...link }: ComponentProps<typeof Link> & {
  folder: string; canMove: boolean
}) {
  const state = useContext(FolderDrag)
  const [over, setOver] = useState(false)

  function handleDragOver(event: DragEvent<HTMLAnchorElement>) {
    if (!canMove || !event.dataTransfer.types.includes(contractTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    setOver(true)
  }

  return <Link {...link} data-folder-drop={over || undefined} onDragOver={handleDragOver}
    onDragLeave={event => {
      const next = event.relatedTarget
      if (!(next instanceof Node) || !event.currentTarget.contains(next)) setOver(false)
    }} onDrop={event => {
      setOver(false)
      if (!canMove || !event.dataTransfer.types.includes(contractTransfer)) return
      event.preventDefault()
      const contract = event.dataTransfer.getData(contractTransfer)
      if (contract) state?.select({ contract, folder })
    }} />
}

export function FolderBranch({ active, initiallyOpen, label, link, children }: {
  active: boolean; initiallyOpen: boolean; label: string; link: ReactNode; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(active || initiallyOpen)
  const id = useId()
  useEffect(() => { if (active) setExpanded(true) }, [active])
  return <li>
    <div className="library-node">
      {children && <Button type="button" variant="ghost" size="icon-xs" aria-label={label}
        aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ChevronRight aria-hidden="true" />
      </Button>}
      {link}
    </div>
    {children && <div id={id} hidden={!expanded}>{children}</div>}
  </li>
}
