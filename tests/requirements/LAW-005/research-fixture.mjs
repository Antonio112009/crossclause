// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const assessment = "2025-06-19"
export const sectionUrl = number => `https://www.legislation.gov.uk/ukpga/1977/50/section/${number}/${assessment}`
export const sectionText = number => `Synthetic section ${number} describes the sample terms for a limited liability review.`
export const caseUrl = "https://caselaw.nationalarchives.gov.uk/ewca/civ/2020/1"
export const question = "Evaluate the private liability clause for Project Juniper."
export const summary = "Risk to the buyer remains if the supplier alone determines the limit."
export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".requests"

export function statute(number) {
  const uri = sectionUrl(number).replace("https:", "http:")
  return `<Legislation xmlns="http://www.legislation.gov.uk/namespaces/legislation" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier>${uri}</dc:identifier><dc:title>Unfair Contract Terms Act 1977</dc:title><dc:modified>2024-01-01</dc:modified>
    <P1 DocumentURI="${uri}" id="section-${number}"><Pnumber>${number}</Pnumber><P1para><Text>${sectionText(number)}</Text></P1para></P1>
  </Legislation>`
}

export const feed = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:tna="https://caselaw.nationalarchives.gov.uk">
  <entry><title>Fictional Trading v Example Manufacturing</title><link rel="alternate" href="${caseUrl}"/>
    <published>2020-01-06T00:00:00Z</published>
    <tna:identifier type="ukncn" slug="ewca/civ/2020/1">[2020] EWCA Civ 1</tna:identifier>
  </entry></feed>`

// The fixture server and browser driver share only a disposable request journal.
const original = globalThis.fetch
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG) globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.origin === process.env.CROSSCLAUSE_URL) return original(input, init)
  appendFileSync(journal, JSON.stringify([request.method, request.url, request.redirect]) + "\n")
  if (request.method === "GET" && !["authorization", "cookie", "referer"].some(name => request.headers.has(name))) {
    for (const number of [3, 11]) if (request.url === sectionUrl(number) + "/data.xml") {
      return new Response(statute(number), { headers: { "content-type": "application/xml" } })
    }
    if (url.origin === "https://caselaw.nationalarchives.gov.uk" && url.pathname === "/atom.xml") {
      return new Response(feed, { headers: { "content-type": "application/atom+xml" } })
    }
  }
  if (request.url !== "https://api.openai.com/v1/responses" || request.method !== "POST" ||
      request.headers.get("authorization") !== "Bearer synthetic-research-key") return new Response(null, { status: 403 })
  const payload = await request.json()
  const data = JSON.parse(payload.input)
  if (data.question !== question || data.agreement?.length !== 1 || !data.agreement[0].text.includes("supplier's discretion") ||
      data.statutes?.length !== 2 || ![3, 11].every((number, i) => data.statutes[i].text.includes(sectionText(number))) ||
      /Fictional Trading|EWCA Civ|caselaw\.nationalarchives|secret invoice/.test(JSON.stringify(payload)) ||
      payload.tools.length || payload.store) return new Response(null, { status: 400 })
  const text = JSON.stringify({ summary, sources: ["S1"], edits: [{
    clause: "1", original: "at the supplier's discretion", replacement: "by written agreement of both parties",
    reason: "A single party can change the limit.", expectedEffect: "Both parties would need to agree.", sources: ["S2"],
  }] })
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 650, output_tokens: 160 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
}
