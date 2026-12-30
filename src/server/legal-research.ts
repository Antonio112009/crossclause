// SPDX-License-Identifier: AGPL-3.0-only
import { DOMParser, type Element } from "@xmldom/xmldom"
import { parseCalendarDate } from "../lib/calendar-date.ts"
import { researchTopics, type CaseLead, type ResearchSnapshot, type ResearchTopic, type Statute } from "../lib/legal-research.ts"

const legislation = "http://www.legislation.gov.uk/namespaces/legislation"
const metadata = "http://www.legislation.gov.uk/namespaces/metadata"
const dc = "http://purl.org/dc/elements/1.1/"
const atom = "http://www.w3.org/2005/Atom"
const archives = "https://caselaw.nationalarchives.gov.uk"
const provisionTag = /^(?:P[1-6](?:para)?|Pnumber|Text|Addition|Substitution|CommentaryRef|Term|Para|UnorderedList|ListItem)$/

export const researchEnabled = () => process.env.CROSSCLAUSE_ONLINE_RESEARCH === "1" &&
  process.env.CROSSCLAUSE_LEGAL_RESEARCH === "1"

function reject(): never {
  throw new Error("Unavailable research source")
}

async function readXml(url: string) {
  const response = await fetch(url, {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { accept: "application/xml, application/atom+xml" },
  })
  if (response.status !== 200 || !response.body || response.redirected ||
      !/^(?:application\/(?:atom\+)?xml|text\/xml)(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
    await response.body?.cancel()
    return reject()
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let xml = ""
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 256 * 1024) {
      await reader.cancel()
      return reject()
    }
    xml += decoder.decode(value, { stream: true })
  }
  xml += decoder.decode()
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return reject()
  const root = new DOMParser({ onError: reject }).parseFromString(xml, "application/xml").documentElement
  if (!root) return reject()
  return root
}

function clean(node: Element) {
  return (node.textContent ?? "").replace(/\s+/gu, " ").trim()
}

function unique(parent: Element, ns: string, name: string) {
  const matches = parent.getElementsByTagNameNS(ns, name)
  if (matches.length !== 1) return reject()
  return matches[0]
}

function checkScope(node: Element) {
  const extent = node.getAttribute("RestrictExtent")?.split("+")
  if (node.hasAttribute("AltVersionRefs") || node.hasAttribute("Status") ||
      node.getAttribute("Match") === "false" || (extent && (!extent.includes("E") || !extent.includes("W")))) reject()
}

async function readStatute(act: string, section: number, date: string, id: string): Promise<Statute> {
  const url = "https://www.legislation.gov.uk/ukpga/" + act + "/section/" + section + "/" + date
  const root = await readXml(url + "/data.xml")
  const matches = (uri: string | null) => uri === url || uri === url.replace("https:", "http:")
  if (root.namespaceURI !== legislation || root.localName !== "Legislation" ||
      !matches(clean(unique(root, dc, "identifier")))) return reject()
  const title = clean(unique(root, dc, "title"))
  const modified = clean(unique(root, dc, "modified"))
  const provision = unique(root, legislation, "P1")
  if (!title || title.length > 180 || !parseCalendarDate(modified) || !matches(provision.getAttribute("DocumentURI")) ||
      provision.getAttribute("id") !== "section-" + section) return reject()
  for (let node: Element | null = provision; node; node = node.parentElement) checkScope(node)
  // Preserve numbering and paragraph boundaries. Never include metadata, change notes or alternate versions.
  const parts: string[] = []
  let first = true
  for (const node of Array.from(provision.getElementsByTagName("*"))) {
    checkScope(node)
    if (node.namespaceURI !== legislation || !provisionTag.test(node.localName ?? "")) return reject()
    if (node.localName === "Pnumber") {
      const number = clean(node)
      if (!number || (first && number !== String(section))) return reject()
      parts.push(first ? number + ". " : "\n(" + number + ") ")
      first = false
    } else if (node.localName === "Text") {
      if (first) return reject()
      parts.push(clean(node) + "\n")
    }
  }
  const text = parts.join("").replace(/\n+/g, "\n").trim()
  if (text.length < 40 || Buffer.byteLength(text) > 12000) return reject()
  return { id, title: title + ", s. " + section, url, modified, text,
    outstanding: root.getElementsByTagNameNS(metadata, "UnappliedEffects").length > 0 }
}

async function findCases(query: string, date: string) {
  const params = new URLSearchParams({ query, order: "relevance", per_page: "10", to: date })
  for (const court of ["ewca/civ", "uksc", "ewhc/comm"]) params.append("court", court)
  const feed = await readXml(archives + "/atom.xml?" + params)
  if (feed.namespaceURI !== atom || feed.localName !== "feed") return reject()
  const leads: CaseLead[] = []
  for (const entry of Array.from(feed.getElementsByTagNameNS(atom, "entry"))) {
    const title = clean(unique(entry, atom, "title"))
    const published = clean(unique(entry, atom, "published")).slice(0, 10)
    if (!parseCalendarDate(published) || published > date || !title || title.length > 400) continue
    const identifier = Array.from(entry.getElementsByTagNameNS(archives, "identifier"))
      .find(node => node.getAttribute("type") === "ukncn")
    const slug = identifier?.getAttribute("slug")
    const match = slug?.match(/^(uksc|ewca\/civ|ewhc\/comm)\/(\d{4})\/(\d{1,7})$/)
    if (!match || !identifier) continue
    const [, court, year, number] = match
    const citation = clean(identifier)
    const label = court === "uksc" ? "UKSC " + number : court === "ewca/civ" ? "EWCA Civ " + number : "EWHC " + number + " (Comm)"
    if (citation.toLowerCase() !== ("[" + year + "] " + label).toLowerCase()) continue
    const url = archives + "/" + slug
    if (!Array.from(entry.getElementsByTagNameNS(atom, "link")).some(link =>
      link.getAttribute("rel") === "alternate" && link.getAttribute("href") === url)) continue
    if (!leads.some(lead => lead.url === url)) leads.push({ title, date: published, url, citation })
    if (leads.length === 3) break
  }
  return leads
}

// Only fixed topics and a server-loaded date reach the two publishers.
export async function lookUpResearch(topic: ResearchTopic, assessment: string): Promise<ResearchSnapshot | null> {
  if (!researchEnabled() || typeof topic !== "string" || !Object.hasOwn(researchTopics, topic) ||
      !parseCalendarDate(assessment) || assessment > new Date().toISOString().slice(0, 10)) return null
  const { act, sections, query } = researchTopics[topic]
  const [statutes, cases] = await Promise.all([
    Promise.all(sections.map((section, i) => readStatute(act, section, assessment, "S" + (i + 1)))).catch(() => null),
    findCases(query, assessment).catch(() => null),
  ])
  if (!statutes) return null
  return { topic, assessment, retrieved: new Date().toISOString(), statutes, cases }
}
