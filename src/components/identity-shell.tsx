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

/** Entry pages pair the form with a small picture of what the workspace does. */
export function EntryShell({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const t = useTranslations("authentication")
  return <div className="entry-shell">
    <main className="entry-main">
      <div className="entry-bar">
        <span className="brand"><span className="brand-mark" aria-hidden="true">C<span>.</span></span>Crossclause</span>
        {actions}
      </div>
      <div className="entry-form">{children}</div>
    </main>
    <aside className="entry-aside">
      <div className="entry-sheets" aria-hidden="true">
        <div className="entry-sheet">
          <p>{t("panelMaster")}</p>
          <strong><span>4.</span> {t("panelPayment")}</strong>
          <i /><i /><i />
        </div>
        <div className="entry-link" />
        <div className="entry-sheet entry-sheet-linked">
          <p>{t("panelOrder")}</p>
          <strong><span>2.</span> {t("panelFees")}</strong>
          <i />
          <em>{t("panelReference")}</em>
          <i />
        </div>
      </div>
      <p className="entry-promise">{t("panelPromise")}</p>
    </aside>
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
