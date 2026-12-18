// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import type { TextVariable } from "@/lib/text-variables"

export function CopySubstitutionList({ fields }: { fields: TextVariable[] }) {
  const t = useTranslations("clientPreview.copyReview")
  if (!fields.length) return null
  return <section aria-label={t("title")} className="my-2 rounded-md border border-amber-500 p-3 print:hidden">
    <strong>{t("title")}</strong>
    <p>{t("description")}</p>
    <ul className="list-disc ps-5 wrap-anywhere">
      {fields.map(field => <li key={field.id}><strong>{field.name}</strong> · {field.value}</li>)}
    </ul>
  </section>
}
