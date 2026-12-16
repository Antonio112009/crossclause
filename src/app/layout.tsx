// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "Services Agreement · Crossclause",
  description: "Crossclause contract editor prototype",
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-GB"><body>{children}</body></html>
}
