// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { SnapshotPdfDownload } from "@/components/snapshot-pdf-download"
import { CopySubstitutionList } from "@/components/copy-substitution-list"
import { LetterheadMarginWarnings } from "@/components/letterhead-margin-warnings"
import { SnapshotPrintFrame } from "@/components/snapshot-print-frame"
import { validUuid } from "@/server/organisations"
import { letterheadTypefaces, plainLetterhead } from "@/lib/letterheads"
import { pendingCopySubstitutions } from "@/lib/text-variables"
import { readClientSnapshot } from "@/server/client-snapshot"
import { readCopySubstitutions } from "@/server/copy-substitutions"
import { readContract } from "@/server/contracts"
import { pdfRendererSocket } from "@/server/client-pdf"
import { buttonVariants } from "@/components/ui/button"

export default async function SnapshotPrintPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const context = await Promise.all([readClientSnapshot(pool, scope, snapshotId), readCopySubstitutions(pool, scope)]).catch(() => undefined)
  if (!context) return <IdentityUnavailable />
  const [source, carried] = context
  if (!source) notFound()
  const saved = carried.length ? await readContract(pool, scope, source.snapshot.revision).catch(() => undefined) : null
  if (saved === undefined || (carried.length && !saved?.canExport)) return <IdentityUnavailable />
  const substitutions = saved ? pendingCopySubstitutions(saved.draft, carried) : []

  const [locale, text, home] = await Promise.all([getLocale(), getTranslations("clientPreview"), getTranslations("home")])
  const versions = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/versions`
  const pdfHref = pdfRendererSocket() ? `${versions}/${snapshotId}/print/pdf` : undefined
  return <IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={`${versions}#snapshot-${snapshotId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {text("versionHistory")}
    </Link>
    <header className="workspace-intro">
      <h1>{text("namedTitle")}</h1>
      <p>{source.draft.title} · {source.snapshot.name} · {text("namedRevision", { revision: source.snapshot.revision })}</p>
      <CopySubstitutionList fields={substitutions} />
      <p>{text("wordPagination", { font: letterheadTypefaces[source.letterhead?.typeface ?? plainLetterhead.typeface].word })}</p>
      {source.letterhead && <LetterheadMarginWarnings style={source.letterhead} />}
      <div className="flex flex-wrap gap-2">
        <a href={`${versions}/${snapshotId}/print/word`}
          className={buttonVariants({ variant: "outline", className: "mt-3" })}>{text("wordDownload")}</a>
        {pdfHref && <SnapshotPdfDownload href={pdfHref} revision={source.snapshot.revision} />}
      </div>
    </header>
    <SnapshotPrintFrame href={`${versions}/${snapshotId}/print/content`} pdfHref={pdfHref} />
  </IdentityShell>
}
