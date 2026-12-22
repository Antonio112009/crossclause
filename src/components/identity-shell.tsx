// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react"
import { useTranslations } from "next-intl"

export function IdentityShell({ children, actions, wide = false, language }: {
  children: ReactNode
  actions?: ReactNode
  wide?: boolean
  language?: string
}) {
  return <div className="identity-shell" lang={language}>
    <header className="topbar identity-topbar">
      <span className="brand"><span className="brand-mark" aria-hidden="true">C<span>.</span></span>Crossclause</span>
      {actions && <div className="header-end">{actions}</div>}
    </header>
    <main className={wide ? "identity-content identity-content-wide" : "identity-content"}>{children}</main>
  </div>
}

export function IdentityUnavailable({ language, heading, description }: {
  language?: string; heading?: string; description?: string
} = {}) {
  const t = useTranslations("authentication")
  return <IdentityShell language={language}>
    <section className="identity-card">
      <h1>{heading ?? t("workspaceUnavailable")}</h1>
      <p>{description ?? t("workspaceUnavailableHelp")}</p>
    </section>
  </IdentityShell>
}
