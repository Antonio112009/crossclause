// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { variableValueLimit, type TextVariable } from "@/lib/text-variables"
import type { LinkedScheduleSnapshot } from "@/server/snapshot-schedules"

function ScheduleSelection({ project, loadSchedules, submitting, loading, setLoading }: {
  project: string; loadSchedules: (project: string) => Promise<LinkedScheduleSnapshot[] | null>; submitting: boolean
  loading: boolean; setLoading: (loading: boolean) => void
}) {
  const t = useTranslations("snapshotCopy")
  const [candidates, setCandidates] = useState<LinkedScheduleSnapshot[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [failed, setFailed] = useState(false)

  async function load() {
    setLoading(true)
    setFailed(false)
    const result = await loadSchedules(project).catch(() => null)
    setCandidates(result)
    setSelected([])
    setFailed(result === null)
    setLoading(false)
  }

  return <fieldset className="identity-form" disabled={submitting || loading}>
    <legend>{t("schedules")}</legend>
    <p>{t("schedulesHelp")}</p>
    <Button type="button" variant="outline" onClick={load}>
      {t(loading ? "loadingSchedules" : candidates ? "reloadSchedules" : "loadSchedules")}
    </Button>
    {failed && <p role="alert" className="identity-error">{t("couldNotLoadSchedules")}</p>}
    {candidates?.length === 0 && <p role="status">{t("noSchedules")}</p>}
    {candidates?.map(item => {
      const target = `${item.contractId}:${item.snapshotId}`
      return <label key={target} className="flex items-center gap-2">
        <input type="checkbox" name="copy-schedule" value={target} checked={selected.includes(target)} onChange={event => {
          const checked = event.currentTarget.checked
          setSelected(current => checked ? [...current, target] : current.filter(value => value !== target))
        }} />
        {t("scheduleOption", item)}
      </label>
    })}
  </fieldset>
}

export function SnapshotCopyForm({ initialName, nameLimit, variables, projects, defaultProject, requestId, loadSchedules, action }: {
  initialName: string; nameLimit: number; variables: TextVariable[]
  projects: { id: string; name: string }[]
  defaultProject: string
  requestId: string
  loadSchedules: (project: string) => Promise<LinkedScheduleSnapshot[] | null>
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("snapshotCopy")
  const actionText = useTranslations("versionActions")
  const router = useRouter()
  const [message, submit, pending] = useActionState(action, null)
  const [copyRequestId] = useState(requestId)
  const [title, setTitle] = useState(initialName)
  const [project, setProject] = useState(defaultProject)
  const [loadingSchedules, setLoadingSchedules] = useState(false)
  const [values, setValues] = useState(() => Object.fromEntries(variables.map(field => [field.id, field.value])))
  const available = projects.some(option => option.id === project)

  // Keep the controlled selection when an action returns a recoverable error.
  return <form className="identity-card identity-form" action={submit} onReset={event => event.preventDefault()}>
    <input type="hidden" name="copyRequestId" value={copyRequestId} />
    <div className="identity-input">
      <label htmlFor="copy-project">{t("destination")}</label>
      <select id="copy-project" name="destination" value={project} required disabled={pending || loadingSchedules}
        onChange={event => setProject(event.currentTarget.value)}>
        {!available && <option value={project} disabled>{t("unavailable")}</option>}
        {projects.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
      {!available && <Button type="button" variant="outline" disabled={pending} onClick={() => router.refresh()}>{t("refresh")}</Button>}
    </div>
    <div className="identity-input">
      <label htmlFor="copy-name">{actionText("copy.title")}</label>
      <input id="copy-name" name="name" value={title} onChange={event => setTitle(event.target.value)} required maxLength={nameLimit} />
    </div>
    {variables.length ? <fieldset className="identity-form" aria-label={actionText("copy.variables")}>
      <legend>{actionText("copy.variables")}</legend>
      {variables.map(field => <div className="identity-input" key={field.id}>
        <label htmlFor={"copy-variable-" + field.id}>{field.name}</label>
        <input id={"copy-variable-" + field.id} name={"copy-variable-" + field.id} value={values[field.id]}
          required maxLength={variableValueLimit} onChange={event => {
            const value = event.target.value
            setValues(current => ({ ...current, [field.id]: value }))
          }} />
      </div>)}
    </fieldset> : <p>{actionText("copy.noVariables")}</p>}
    {available && <ScheduleSelection key={project} project={project} loadSchedules={loadSchedules} submitting={pending}
      loading={loadingSchedules} setLoading={setLoadingSchedules} />}
    <Button type="submit" disabled={pending || loadingSchedules || !available}>{actionText(pending ? "creating" : "copy.submit")}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
