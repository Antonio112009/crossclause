// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { getLocale } from "next-intl/server"
import "./globals.css"

export const metadata: Metadata = {
  title: "Services Agreement · Crossclause",
  description: "Crossclause contract editor prototype",
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang={await getLocale()}><body>{children}</body></html>
}
