// SPDX-License-Identifier: AGPL-3.0-only
import { ShieldCheck as PageIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { signInLocation } from "@/lib/contract-links"
import { readOrganisation } from "@/server/organisations"
import { readOrganisationTwoFactor } from "@/server/organisation-two-factor"
import { saveOrganisationTwoFactor } from "./actions"
import { PolicyForm } from "./policy-form"

export default async function OrganisationSecurityPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  const workspace = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId, workspace + "/security")
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const settings = await Promise.all([readOrganisation(pool, scope), readOrganisationTwoFactor(pool, scope)])
    .catch(() => undefined)
  if (!settings) return <IdentityUnavailable />
  const [organisation, policy] = settings
  if (organisation?.role !== "owner" || !policy) notFound()
  const t = await getTranslations("organisationSecurity")
  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="two-factor-policy-title">
      <h2 id="two-factor-policy-title">{t("twoFactor")}</h2>
      <p role="status">{t(policy.required ? "statusOn" : "statusOff")}</p>
      {identity.factorConfirmed ? <PolicyForm key={policy.version} required={policy.required} field={t("field")}
        on={t("required")} off={t("optional")} save={t("save")} saving={t("saving")}
        action={saveOrganisationTwoFactor.bind(null, organisationId, policy.version)} />
        : <p>{t("verifyFirst")} <Link href={signInLocation("sign-in/second-factor", workspace + "/security")}
          className="stored-project-link">{t("setUp")}</Link></p>}
    </section>
  </IdentityShell>
}
