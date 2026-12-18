// SPDX-License-Identifier: AGPL-3.0-only
export async function fetchSnapshotPdf(href: string, signal?: AbortSignal) {
  const response = await fetch(href, { cache: "no-store", redirect: "error", signal })
  if (!response.ok || response.headers.get("content-type") !== "application/pdf") throw Error("PDF unavailable")
  return response.blob()
}
