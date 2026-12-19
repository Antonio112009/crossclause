// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { letterheadPrintMarginFontSize, letterheadPrintMarginWidths, letterheadTypefaces, type LetterheadStyle } from "@/lib/letterheads"

const cssPixelsPerMillimetre = 96 / 25.4
const marginLines = ["runningHeader", "footer"] as const
type MarginLine = typeof marginLines[number]

export function LetterheadMarginWarnings({ style }: { style: LetterheadStyle }) {
  const t = useTranslations("marginWarnings")
  const { paper, margin, typeface, runningHeader, footer } = style
  const key = JSON.stringify([paper, margin, typeface, runningHeader, footer])
  const [measured, setMeasured] = useState<{ key: string; warnings: MarginLine[] }>()
  const warnings = measured?.key === key ? measured.warnings : []

  useEffect(() => {
    if (!runningHeader && !footer) return
    const context = document.createElement("canvas").getContext("2d")
    if (!context) return
    const width = letterheadPrintMarginWidths({ paper, margin })
    const wording = { runningHeader, footer }
    let cancelled = false
    void document.fonts.ready.then(() => {
      if (cancelled) return
      context.font = letterheadPrintMarginFontSize + "pt " + letterheadTypefaces[typeface].css
      const warnings = marginLines.filter(line => {
        const text = wording[line]?.replace(/ +/g, " ")
        return text && context.measureText(text).width > width[line] * cssPixelsPerMillimetre
      })
      setMeasured({ key, warnings })
    })
    return () => { cancelled = true }
  }, [paper, margin, typeface, runningHeader, footer, key])

  return <div aria-live="polite" className="letterhead-margin-warnings">
    {warnings.length > 0 && <ul>
      {warnings.map(line => <li key={line}>{t(line)}</li>)}
    </ul>}
  </div>
}
