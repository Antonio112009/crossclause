// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { LinkExplorer } from "@/components/link-explorer"
import { buttonVariants } from "@/components/ui/button"
import type { NodeKey, ProjectMap } from "@/lib/project-link-map"

export function ProjectLinkMap({ map, start }: { map: ProjectMap; start?: NodeKey }) {
  const router = useRouter()
  const t = useTranslations("linkMap")
  const text = useTranslations("projectLinkMap")
  const nodes = new Map(map.contracts.flatMap(contract => contract.nodes.map(node => [node.key, node.href] as const)))
  if (!nodes.size) return <p className="projects-empty">{text("noContracts")}</p>

  return <section className="link-map project-map" aria-label={text("title")}>
    <LinkExplorer map={map} start={start} refresh={() => router.refresh()}
      open={(key, title) => <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={nodes.get(key)!} prefetch={false}
        aria-label={t("openNamed", { title })}>{t("open")}</Link>} />
  </section>
}
