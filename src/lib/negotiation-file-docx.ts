// SPDX-License-Identifier: AGPL-3.0-only
import { DOMParser, type Element } from "@xmldom/xmldom"
import type { ReturnWarning } from "./negotiation-file.ts"

function invalid(): never {
  throw Error("invalid")
}

function checksum(bytes: Uint8Array) {
  let crc = -1
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}

// Read only the main document part. No extraction to disk, relationship
// resolution, embedded documents or macro processing. Bound decompression
// independently of the size claimed in the central directory.
async function documentXml(buffer: ArrayBuffer) {
  const data = new DataView(buffer)
  const u16 = (pos: number) => data.getUint16(pos, true)
  const u32 = (pos: number) => data.getUint32(pos, true)
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const nameAt = (start: number, length: number) => decoder.decode(new Uint8Array(buffer, start, length))
  let end = buffer.byteLength - 22
  const first = Math.max(0, end - 65535)
  while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)) end--
  if (end < first || u32(end + 4) || u16(end + 8) !== u16(end + 10)) invalid()
  const count = u16(end + 10)
  const directory = u32(end + 16)
  if (count > 4096 || directory + u32(end + 12) !== end) invalid()
  let offset = directory
  let part: number | undefined
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) invalid()
    const length = u16(offset + 28)
    if (nameAt(offset + 46, length) === "word/document.xml") {
      if (part !== undefined) invalid()
      part = offset
    }
    offset += 46 + length + u16(offset + 30) + u16(offset + 32)
  }
  if (part === undefined || offset !== end) invalid()
  const local = u32(part + 42)
  const method = u16(part + 10)
  const flags = u16(part + 8)
  const size = u32(part + 24)
  if (size > 4 * 1024 * 1024) throw Error("size")
  if ((flags & 1) || (method !== 0 && method !== 8) || u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags || u16(local + 8) !== method ||
      nameAt(local + 30, u16(local + 26)) !== "word/document.xml") invalid()
  const start = local + 30 + u16(local + 26) + u16(local + 28)
  const stop = start + u32(part + 20)
  if (stop > directory) invalid()
  const bytes = new Uint8Array(buffer, start, stop - start)
  let xml = bytes
  if (method === 8) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))
    const reader = stream.getReader()
    xml = new Uint8Array(size)
    let written = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (written + value.byteLength > size) {
        await reader.cancel()
        invalid()
      }
      xml.set(value, written)
      written += value.byteLength
    }
    if (written !== size) invalid()
  }
  if (xml.length !== size || checksum(xml) !== u32(part + 16)) invalid()
  return decoder.decode(xml)
}

const wordNamespaces = ["http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main"]

export async function readWord(buffer: ArrayBuffer, warnings: Set<ReturnWarning>) {
  const xml = await documentXml(buffer)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) invalid()
  // Limit node and attribute overhead before allocating a document tree.
  if ((xml.match(/</g)?.length ?? 0) > 160_000 || (xml.match(/=/g)?.length ?? 0) > 160_000) throw Error("size")
  const root = new DOMParser({ onError: invalid }).parseFromString(xml, "application/xml").documentElement
  if (!root || root.localName !== "document" || !root.namespaceURI || !wordNamespaces.includes(root.namespaceURI)) invalid()
  const ns = root.namespaceURI
  const children = (node: Element) => Array.from(node.children)
  const child = (node: Element | undefined, name: string) =>
    node && children(node).find(n => n.namespaceURI === ns && n.localName === name)
  const body = child(root, "body")
  if (!body || root.getElementsByTagNameNS(ns, "body").length !== 1) invalid()
  if (/<(?:[\w.-]+:)?(?:[a-zA-Z]+PrChange|move(?:From|To)RangeStart)\b/.test(xml)) warnings.add("tracked")

  let text = ""
  let fields = 0
  function visit(node: Element, depth = 0) {
    if (depth > 96) invalid()
    if (node.namespaceURI !== ns) {
      warnings.add("unsupported")
      return
    }
    const tag = node.localName!
    if (/^(ins|del|delText|moveFrom|moveTo)$/.test(tag)) warnings.add("tracked")
    if (/^(del|delText|moveFrom)$/.test(tag)) return
    if (tag.startsWith("comment")) {
      warnings.add("comments")
      return
    }
    if (tag === "tbl" || tag === "sectPr" || (tag === "pPr" && child(node, "numPr"))) warnings.add("layout")
    // Word fields can contain cached author names, paths and other metadata
    // alongside their instructions. Leave both out, including nested fields.
    if (tag === "fldChar") {
      warnings.add("unsupported")
      const kind = node.getAttributeNS(ns, "fldCharType")
      if (kind === "begin") fields++
      else if (!fields || (kind !== "end" && kind !== "separate")) invalid()
      else if (kind === "end") fields--
      return
    }
    if (/^(altChunk|drawing|pict|object|footnoteReference|endnoteReference|sym|fldSimple|instrText|txbxContent|subDoc)$/.test(tag)) {
      warnings.add("unsupported")
      return
    }
    // Only descend through visible document containers. In particular, tabs
    // in formatting properties and runs in deleted rows are not body text.
    if (tag === "tr" && child(child(node, "trPr"), "del")) {
      warnings.add("tracked")
      return
    }
    if (tag === "r") {
      const properties = child(node, "rPr")
      const hidden = child(properties, "vanish") ?? child(properties, "webHidden")
      if (hidden && !["0", "off", "false"].includes(hidden.getAttributeNS(ns, "val") ?? "")) {
        warnings.add("unsupported")
        return
      }
    }
    if (tag === "t") {
      if (node.children.length || node.parentElement?.localName !== "r") invalid()
      if (!fields) text += node.textContent ?? ""
    } else if (tag === "br" || tag === "cr") text += "\n"
    else if (tag === "tab") text += "\t"
    else if (tag === "noBreakHyphen") text += "‑"
    else if (/^(body|p|r|ins|moveTo|tbl|tr|tc|hyperlink|smartTag|sdt|sdtContent|customXml|dir|bdo)$/.test(tag)) {
      for (const element of children(node)) visit(element, depth + 1)
      if (tag === "p") {
        if (child(child(child(node, "pPr"), "rPr"), "del")) warnings.add("tracked")
        else text += "\n"
      }
    }
  }
  visit(body)
  if (fields) invalid()
  return text
}
