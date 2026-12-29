// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"

export function Brand() {
  return <span className="brand"><BrandName /></span>
}

/** The product name leads Home from every signed-in page. */
export function HomeLink() {
  const t = useTranslations("brand")
  return <a className="brand" href="/workspace" aria-label={t("home")} title={t("home")}><BrandName /></a>
}

function BrandName() {
  return <><span className="brand-mark" aria-hidden="true">C<span>.</span></span><span className="brand-name">Crossclause</span></>
}
