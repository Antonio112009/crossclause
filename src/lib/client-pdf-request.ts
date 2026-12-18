// SPDX-License-Identifier: AGPL-3.0-only
export async function fetchClientPdf(href: string, signal?: AbortSignal, method: "GET" | "POST" = "GET") {
  const response = await fetch(href, { method, cache: "no-store", redirect: "error", signal })
  if (!response.ok || response.headers.get("content-type") !== "application/pdf") throw Error("PDF unavailable")
  return response.blob()
}
