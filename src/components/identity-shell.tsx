// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react"

export function IdentityShell({ children, actions, wide = false, language = "en-GB" }: {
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

export function IdentityUnavailable({ language = "en-GB", heading = "Workspace unavailable",
  description = "The sign-in service could not be reached. Try again or contact the installation operator." }: {
  language?: string; heading?: string; description?: string
} = {}) {
  return <IdentityShell language={language}>
    <section className="identity-card">
      <h1>{heading}</h1>
      <p>{description}</p>
    </section>
  </IdentityShell>
}
