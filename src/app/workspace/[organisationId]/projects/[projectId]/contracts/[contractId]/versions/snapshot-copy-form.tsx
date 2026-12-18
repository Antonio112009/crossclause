// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { variableValueLimit, type TextVariable } from "@/lib/text-variables"

export function SnapshotCopyForm({ initialName, nameLimit, variables, projects, defaultProject, requestId, labels, action }: {
  initialName: string; nameLimit: number; variables: TextVariable[]
  projects: { id: string; name: string }[]
  defaultProject: string
  requestId: string
  labels: { destination: string; unavailable: string; refresh: string }
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const router = useRouter()
  const [message, submit, pending] = useActionState(action, null)
  const [copyRequestId] = useState(requestId)
  const [title, setTitle] = useState(initialName)
  const [project, setProject] = useState(defaultProject)
  const [values, setValues] = useState(() => Object.fromEntries(variables.map(field => [field.id, field.value])))
  const available = projects.some(option => option.id === project)

  // Keep the controlled selection when an action returns a recoverable error.
  return <form className="identity-card identity-form" action={submit} onReset={event => event.preventDefault()}>
    <input type="hidden" name="copyRequestId" value={copyRequestId} />
    <div className="identity-input">
      <label htmlFor="copy-project">{labels.destination}</label>
      <select id="copy-project" name="destination" value={project} required onChange={event => setProject(event.currentTarget.value)}>
        {!available && <option value={project} disabled>{labels.unavailable}</option>}
        {projects.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      {!available && <Button type="button" variant="outline" disabled={pending} onClick={() => router.refresh()}>{labels.refresh}</Button>}
    </div>
    <div className="identity-input">
      <label htmlFor="copy-name">New draft title</label>
      <input id="copy-name" name="name" value={title} onChange={event => setTitle(event.target.value)} required maxLength={nameLimit} />
    </div>
    {variables.length ? <fieldset className="identity-form" aria-label="Text variables">
      <legend>Text variables</legend>
      {variables.map(field => <div className="identity-input" key={field.id}>
        <label htmlFor={"copy-variable-" + field.id}>{field.name}</label>
        <input id={"copy-variable-" + field.id} name={"copy-variable-" + field.id} value={values[field.id]}
          required maxLength={variableValueLimit} onChange={event => {
            const value = event.target.value
            setValues(current => ({ ...current, [field.id]: value }))
          }} />
      </div>)}
    </fieldset> : <p>This snapshot contains no text variables.</p>}
    <Button type="submit" disabled={pending || !available}>{pending ? "Creating…" : "Create copy"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
