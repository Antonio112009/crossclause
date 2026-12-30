// SPDX-License-Identifier: AGPL-3.0-only
import { getTranslations } from "next-intl/server"
import { conversionRate, openAiKey } from "@/server/openai"
import { CheckConnection } from "./check-connection"

export async function OpenAiConnection({ organisationId }: { organisationId: string }) {
  const t = await getTranslations("modelChat")
  const connected = Boolean(openAiKey())
  return <section aria-label={t("connection")} className="mt-4 grid gap-2 rounded-xl border border-border bg-background p-5 text-sm">
    <h2 className="font-semibold">{t("connection")}</h2>
    <p>{t(connected ? "checkHelp" : "needsKey")}</p>
    {connected && !conversionRate() && <p>{t("needsRate")}</p>}
    {connected && <CheckConnection organisationId={organisationId} />}
  </section>
}
