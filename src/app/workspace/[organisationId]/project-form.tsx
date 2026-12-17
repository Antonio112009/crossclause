// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { addProject } from "./actions"

export function ProjectForm({ organisationId, requestId, nameLimit }: { organisationId: string; requestId: string; nameLimit: number }) {
  const action = addProject.bind(null, organisationId, requestId)
  const [message, submit, pending] = useActionState(action, null)
  const [name, setName] = useState("")

  return <form className="project-form identity-form" action={submit}>
    <label htmlFor="project-name">Project name</label>
    <div className="project-form-row">
      <input id="project-name" name="name" value={name} onChange={event => setName(event.target.value)} maxLength={nameLimit} required />
      <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create project"}</Button>
    </div>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
