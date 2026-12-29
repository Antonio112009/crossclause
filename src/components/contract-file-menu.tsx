// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Menu } from "@base-ui/react/menu"
import { ChevronDown, Download, FileClock, FileText, ScanEye, BookmarkPlus, Tags } from "lucide-react"
import { useTranslations } from "next-intl"
import { useRef } from "react"
import { Button } from "@/components/ui/button"

const item = "flex items-center gap-3 rounded-md px-3 py-2 text-sm outline-none data-highlighted:bg-muted data-highlighted:text-primary data-disabled:opacity-50"

export function ContractFileMenu({ href, revision, fixed, canWrite, unsaved, download, preview, busy }: {
  href: string; revision: number; fixed: boolean; canWrite: boolean; unsaved: boolean
  download?: () => void; preview?: () => void; busy: boolean
}) {
  const t = useTranslations("editorFile")
  const portal = useRef<HTMLDivElement>(null)
  const versions = href + "/versions"
  return <div ref={portal}>
    <Menu.Root modal={false}>
      <Menu.Trigger render={<Button size="sm" variant="outline" />}>
        {t("file")}<ChevronDown data-icon="inline-end" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal container={portal}>
        <Menu.Positioner align="start" sideOffset={5} className="z-50">
          <Menu.Popup className="min-w-56 rounded-xl border border-border bg-background p-1 text-foreground shadow-lg outline-none"
            onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
            {canWrite && !fixed && (unsaved
              ? <Menu.Item className={item} disabled><BookmarkPlus size={16} aria-hidden="true" />{t("save")}</Menu.Item>
              : <Menu.LinkItem className={item} href={versions + "?nameRevision=" + revision + "#item-name"}>
                <BookmarkPlus size={16} aria-hidden="true" />{t("save")}
              </Menu.LinkItem>)}
            <Menu.LinkItem className={item} href={versions + "?history=named"}><FileClock size={16} aria-hidden="true" />{t("versions")}</Menu.LinkItem>
            <Menu.LinkItem className={item} href={href + "/details"}>
              <FileText size={16} aria-hidden="true" />{t(fixed ? "current" : "details")}
            </Menu.LinkItem>
            <Menu.LinkItem className={item} href={href + "/tags"}><Tags size={16} aria-hidden="true" />{t("tags")}</Menu.LinkItem>
            {download && <Menu.Separator className="my-1 border-t border-border" />}
            {download && <Menu.Item className={item} disabled={busy} onClick={download}>
              <Download size={16} aria-hidden="true" />{t("download")}
            </Menu.Item>}
            {preview && <Menu.Item className={item} onClick={preview}>
              <ScanEye size={16} aria-hidden="true" />{t("preview")}
            </Menu.Item>}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  </div>
}
