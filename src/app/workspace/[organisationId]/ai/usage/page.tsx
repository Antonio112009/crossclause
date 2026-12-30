// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { Button } from "@/components/ui/button"
import { aiPurposes } from "@/lib/ai-policy"
import { readAiUsage, usagePageSize, usageStatuses, type UsageTotals } from "@/server/ai-usage"
import { validUuid } from "@/server/organisations"

export default async function AiUsagePage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const settings = `/workspace/${organisationId}/ai`
  const path = settings + "/usage"
  const identity = await workspaceIdentity(organisationId, path)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const report = await readAiUsage(identity.runtime.applicationPool, scope, await searchParams).catch(() => undefined)
  if (report === undefined) return <IdentityUnavailable />
  if (!report) notFound()
  const { filters, projects, contracts, runs, totals, month } = report
  const [t, permissions, format] = await Promise.all([
    getTranslations("aiUsage"), getTranslations("aiPermissions"), getFormatter(),
  ])
  const money = (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
  const tokens = (amount: number | null) => amount === null ? t("unknown") : format.number(amount)
  const summary = {
    estimate: money(report.spentPence), reserved: money(report.reservedPence),
    outstanding: format.number(report.outstanding), remaining: money(report.remainingPence),
  }
  const pages = Math.ceil(totals.count / usagePageSize)
  if (filters.page > Math.max(1, pages)) notFound()
  function pageHref(page: number) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...filters, page })) if (value) query.set(key, String(value))
    return path + "?" + query + "#calls"
  }
  function breakdownRow(label: string, data: UsageTotals) {
    return <tr key={label}>
      <th scope="row" className="text-left font-medium wrap-anywhere">{label}</th>
      <td>{format.number(data.count)}</td>
      <td>{tokens(data.inputTokens)}</td>
      <td>{tokens(data.cachedTokens)}</td>
      <td>{tokens(data.outputTokens)}</td>
      <td>{data.outstanding === data.count ? t("unknown") : money(data.spentPence)}</td>
      <td>{money(data.reservedPence)}</td>
    </tr>
  }

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId} overview>
    <header className="workspace-intro project-heading">
      <h1>{t("title")}</h1>
      <Link href={settings} className="stored-project-link" prefetch={false}>{permissions("title")}</Link>
    </header>
    <section className="rounded-xl border border-border bg-background p-5" aria-labelledby="ai-month">
      <h2 id="ai-month" className="font-semibold">{t("organisation", { month })}</h2>
      <dl className="my-3 grid grid-cols-2 gap-4 rounded-lg bg-muted p-4 sm:grid-cols-4">
        {Object.entries(summary).map(([label, value]) => <div key={label}>
          <dt className="text-sm text-[color:var(--soft)]">{t(`summary.${label}`)}</dt>
          <dd className="mt-1 text-xl font-semibold text-primary tabular-nums wrap-anywhere">{value}</dd>
        </div>)}
      </dl>
      <p className="text-sm text-[color:var(--soft)]">{t("budget", { limit: money(report.monthlyPence) })}</p>
    </section>
    <section className="workspace-projects" aria-labelledby="ai-breakdown">
      <h2 id="ai-breakdown">{t("breakdown")}</h2>
      <form action={path} method="get" aria-label={t("breakdown")} className="rounded-xl border border-border bg-background p-5">
        <fieldset className="grid min-w-0 gap-4 sm:grid-cols-3">
          <label className="identity-input">{t("month")}
            <input type="month" name="month" defaultValue={month} required />
          </label>
          <label className="identity-input">{t("project")}
            <select name="project" defaultValue={filters.project}>
              <option value="">{t("allProjects")}</option>
              {filters.project && !projects.some(p => p.id === filters.project) &&
                <option value={filters.project}>{t("unavailable")}</option>}
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label className="identity-input">{t("contract")}
            <select name="contract" defaultValue={filters.contract}>
              <option value="">{t("allContracts")}</option>
              {filters.contract && !contracts.some(c => c.id === filters.contract) &&
                <option value={filters.contract}>{t("unavailable")}</option>}
              {contracts.map(item => <option key={item.id} value={item.id}>{item.title} · {item.project}</option>)}
            </select>
          </label>
          <label className="identity-input">{t("purpose")}
            <select name="purpose" defaultValue={filters.purpose}>
              <option value="">{t("allTasks")}</option>
              {aiPurposes.map(task => <option key={task} value={task}>{permissions(`purposes.${task}`)}</option>)}
            </select>
          </label>
          <label className="identity-input">{t("model")}
            <select name="model" defaultValue={filters.model}>
              <option value="">{t("allModels")}</option>
              {report.models.map(model => <option key={model} value={model}>{model === "unknown" ? t("unknown") : model}</option>)}
            </select>
          </label>
          <label className="identity-input">{t("status")}
            <select name="status" defaultValue={filters.status}>
              <option value="">{t("allStatuses")}</option>
              {usageStatuses.map(status => <option key={status} value={status}>{t(status)}</option>)}
            </select>
          </label>
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Button type="submit" size="lg">{t("apply")}</Button>
          <Link href={path + "?month=" + month} prefetch={false} className="stored-project-link">{t("clear")}</Link>
        </div>
      </form>
      {!totals.count ? <p role="status">{t("empty")}</p> : <>
        <div className="overflow-x-auto rounded-xl border border-border bg-background">
          <table aria-label={t("breakdown")} className="w-full min-w-164 text-right tabular-nums [&_td]:p-3 [&_th]:p-3">
            <thead className="bg-muted text-sm"><tr>
              <th scope="col" className="text-left">{t("group")}</th>
              {["count", "input", "cached", "output", "estimate", "reserved"].map(key =>
                <th scope="col" key={key}>{t(`columns.${key}`)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border">{report.byModel.map(row =>
              breakdownRow(`${row.providerLabel ?? permissions(`providers.${row.provider}`)} · ${row.model ?? t("unknown")}`, row))}</tbody>
            <tbody className="divide-y divide-border border-y border-border">
              {report.byPurpose.map(row => breakdownRow(permissions(`purposes.${row.purpose}`), row))}
            </tbody>
            <tfoot className="bg-muted font-semibold">{breakdownRow(t("total"), totals)}</tfoot>
          </table>
        </div>
        <p className="text-sm text-[color:var(--soft)]">{t("tokenHint")}{" "}
          {(totals.missingTokens > 0 || totals.missingCache > 0) &&
            t("partial", { missing: totals.missingTokens, cache: totals.missingCache })}</p>
      </>}
    </section>
    {totals.count > 0 && <section className="workspace-projects" aria-labelledby="calls">
      <h2 id="calls">{t("calls")}</h2>
      <div className="overflow-x-auto rounded-xl border border-border bg-background">
        <table aria-label={t("calls")} className="w-full min-w-172 table-fixed text-left text-sm wrap-anywhere [&_td]:p-3 [&_th]:p-3">
          <thead className="bg-muted"><tr>
            {["time", "document", "task", "tokens", "cost"].map(key => <th scope="col" key={key}>{t(`columns.${key}`)}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-border align-top">{runs.map(run =>
            <tr key={run.requestId} data-request-id={run.requestId} data-status={run.status}>
              <td>
                <time dateTime={run.reservedAt}>{format.dateTime(new Date(run.reservedAt),
                  { timeZone: "UTC", dateStyle: "short", timeStyle: "medium" })}</time>
                <details className="mt-1">
                  <summary className="cursor-pointer text-primary">{t("details")}</summary>
                  <dl className="mt-2 text-xs [&_dd]:mb-2 [&_dt]:font-semibold">
                    <dt>{t("request")}</dt><dd><code>{run.requestId}</code></dd>
                    <dt>{t("route")}</dt><dd><code>{run.routeId ?? t("unknown")}</code></dd>
                    <dt>{t("returned")}</dt><dd>{run.returnedModel ?? t("unknown")}</dd>
                    <dt>{t("bytes")}</dt><dd>{format.number(run.bytes)}</dd>
                    <dt>{t("rate")}</dt><dd>{run.pencePerDollar === null ? t("unknown") : money(run.pencePerDollar)}</dd>
                  </dl>
                </details>
              </td>
              <td>{run.title && run.projectId && run.contractId
                ? <Link className="font-medium text-primary" prefetch={false}
                  href={`/workspace/${organisationId}/projects/${run.projectId}/contracts/${run.contractId}`}>{run.title}</Link>
                : t("unavailable")}
                <p className="text-xs text-[color:var(--soft)]">{run.projectName ?? t("unavailable")}</p></td>
              <td>{permissions(`purposes.${run.purpose}`)}
                <p className="text-xs text-[color:var(--soft)]">{run.providerLabel ?? permissions(`providers.${run.provider}`)}</p>
                <p className="text-xs text-[color:var(--soft)]">{run.requestedModel ?? t("unknown")}</p>
                <p className="mt-1 text-xs">{t("reasoning", { depth: run.reasoningDepth ? t(`depths.${run.reasoningDepth}`) : t("unknown") })}</p>
              </td>
              <td className="tabular-nums">
                <p>{t("input", { amount: tokens(run.inputTokens) })}</p>
                <p>{t("cached", { amount: tokens(run.cachedTokens) })}</p>
                <p>{t("output", { amount: tokens(run.outputTokens) })}</p>
              </td>
              <td className="tabular-nums">
                <strong>{run.spentPence === null ? t("unknown") : money(run.spentPence)}</strong>
                <p>{t(run.status)}</p>
                <p className="text-xs text-[color:var(--soft)]">{t("ceiling", { limit: money(run.maxPence) })}</p>
              </td>
            </tr>)}</tbody>
        </table>
      </div>
      {pages > 1 && <nav className="flex flex-wrap items-center justify-between gap-4" aria-label={t("calls")}>
        {filters.page > 1 && <Link href={pageHref(filters.page - 1)} prefetch={false} className="stored-project-link">{t("previous")}</Link>}
        <span>{t("page", { page: filters.page, pages })}</span>
        {filters.page < pages && <Link href={pageHref(filters.page + 1)} prefetch={false} className="stored-project-link">{t("next")}</Link>}
      </nav>}
    </section>}
  </WorkspaceShell></RecheckOnRestore>
}
