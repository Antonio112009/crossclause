// SPDX-License-Identifier: AGPL-3.0-only
const fetchInternet = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname !== "api.company-information.service.gov.uk") return fetchInternet(input, init)
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  if (headers.get("authorization") !== "Basic " + Buffer.from("companies-house-fixture-key:").toString("base64")) {
    return new Response(null, { status: 401 })
  }
  if (url.pathname === "/company/SC123456") return Response.json({
    company_name: "Synthetic Registry Studio Limited", company_number: "SC123456", company_status: "active",
    registered_office_address: {
      premises: "12", address_line_1: "12 Sample Street", locality: "Edinburgh", postal_code: "EH1 1AA", country: "Scotland",
    },
  })
  if (url.pathname === "/company/SC123457") return Response.json({
    company_name: "Synthetic Studio Without Address", company_number: "SC123457",
  })
  return new Response(null, { status: 404 })
}
