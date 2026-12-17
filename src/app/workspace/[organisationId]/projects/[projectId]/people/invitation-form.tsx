// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { inviteToProject, removeProjectAccess, revokeInvitation } from "./actions"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export function ProjectInvitationForm({ organisationId, projectId, requestId, pendingIds }: {
  organisationId: string; projectId: string; requestId: string; pendingIds: string[]
}) {
  const [state, submit, pending] = useActionState(inviteToProject.bind(null, organisationId, projectId), { requestId })
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("reader")
  const [copied, setCopied] = useState<string>()
  const invitation = state.invitation && pendingIds.includes(state.invitation.id) ? state.invitation : undefined

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(link)
    } catch {
      document.getElementById("invitation-link")?.focus()
    }
  }

  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <label className="identity-input">Email address
        <input type="email" name="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} />
      </label>
      <label className="identity-input">Project role
        <select name="role" value={role} onChange={event => setRole(event.target.value)}>
          <option value="reader">Reader</option>
          <option value="reviewer">Reviewer</option>
          <option value="editor">Editor</option>
        </select>
      </label>
      <Button type="submit">{pending ? "Creating…" : "Create invitation"}</Button>
    </fieldset>
    {state.message && <p className="identity-error" role="alert">{state.message}</p>}
    {invitation && <div className="invitation-result">
      <label className="identity-input" htmlFor="invitation-link">Invitation for {invitation.email}</label>
      <div className="project-form-row">
        <input id="invitation-link" value={invitation.link} readOnly onFocus={event => event.target.select()} />
        <Button type="button" variant="outline" onClick={() => copy(invitation.link)}>Copy link</Button>
      </div>
      <p role="status">{copied === invitation.link ? "Link copied." : "Share this link privately."}
        {" "}Expires {utcDate.format(new Date(invitation.expiresAt))} UTC.</p>
    </div>}
  </form>
}

export function RevokeInvitationButton({ organisationId, projectId, id }: {
  organisationId: string; projectId: string; id: string
}) {
  const [error, submit, pending] = useActionState(revokeInvitation.bind(null, organisationId, projectId, id), null)
  return <form action={submit}>
    <Button type="submit" variant="outline" disabled={pending}>{pending ? "Revoking…" : "Revoke"}</Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}

export function RemoveProjectAccessButton({ organisationId, projectId, id, name, version }: {
  organisationId: string; projectId: string; id: string; name: string; version: string
}) {
  const [error, submit, pending] = useActionState(removeProjectAccess.bind(null, organisationId, projectId, id, version), null)
  return <form action={submit}>
    <Button type="submit" variant="outline" aria-label={`Remove access for ${name}`} disabled={pending}>
      {pending ? "Removing…" : "Remove access"}
    </Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}
