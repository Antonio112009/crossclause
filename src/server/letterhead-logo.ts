// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import { inflateSync } from "node:zlib"
import type { Pool } from "pg"
import { PNG } from "pngjs"
import { letterheadLogoBytes, letterheadLogoDimension, validLogoSha256 } from "../lib/letterhead-logo.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const animatedPngChunks = new Set(["acTL", "fcTL", "fdAT"])

export type StoredLetterheadLogo = { sha256: string; png: Buffer; width: number; height: number }

export async function normaliseLetterheadLogo(file: File): Promise<StoredLetterheadLogo | null> {
  if (file.size < 33 || file.size > letterheadLogoBytes) return null
  const source = Buffer.from(await file.arrayBuffer())
  if (!source.subarray(0, 8).equals(pngSignature) || source.readUInt32BE(8) !== 13 ||
    source.toString("ascii", 12, 16) !== "IHDR") return null
  const width = source.readUInt32BE(16)
  const height = source.readUInt32BE(20)
  if (width < 1 || height < 1 || width > letterheadLogoDimension || height > letterheadLogoDimension) return null

  // pngjs bounds ordinary PNG decompression. Check the compressed rows separately for Adam7 images.
  const interlaced = source[28] === 1
  const compressed: Buffer[] = []
  for (let offset = 8; offset + 12 <= source.length;) {
    const length = source.readUInt32BE(offset)
    const type = source.toString("ascii", offset + 4, offset + 8)
    const end = offset + length + 12
    if (end > source.length || animatedPngChunks.has(type)) return null
    if (interlaced && type === "IDAT") compressed.push(source.subarray(offset + 8, end - 4))
    offset = end
    if (type === "IEND" && offset !== source.length) return null
  }
  try {
    if (interlaced) inflateSync(Buffer.concat(compressed), { maxOutputLength: 8 * width * height + 7 * height })
    const pixels = PNG.sync.read(source, { checkCRC: true })
    const clean = new PNG({ width, height, fill: false })
    clean.data = pixels.data
    const png = PNG.sync.write(clean)
    if (png.length > letterheadLogoBytes) return null
    return { sha256: createHash("sha256").update(png).digest("hex"), png, width, height }
  } catch {
    return null
  }
}

export function readLetterheadLogo(pool: Pool, scope: OrganisationScope, sha256: string, presentationProjectId?: string) {
  if (!validLogoSha256(sha256)) return Promise.resolve(null)
  return withOrganisationRead(pool, scope, async client => {
    if (presentationProjectId) {
      await client.query("SELECT set_config('crossclause.presentation_project_id', $1, true)", [presentationProjectId])
    }
    const { rows } = await client.query<StoredLetterheadLogo>(`
      SELECT sha256, png, width, height FROM crossclause.letterhead_logo
      WHERE organisation_id = $1 AND sha256 = $2
    `, [scope.organisationId, sha256])
    return rows[0] ?? null
  })
}

export async function resolveClientLogo(pool: Pool, scope: OrganisationScope, sha256?: string, presentationProjectId?: string) {
  if (!sha256) return undefined
  const logo = await readLetterheadLogo(pool, scope, sha256, presentationProjectId)
  if (!logo) throw Error("Letterhead logo is unavailable")
  return logo
}

export function letterheadLogoDataUrl(logo: StoredLetterheadLogo) {
  return "data:image/png;base64," + logo.png.toString("base64")
}

export function letterheadLogoResponse(logo: StoredLetterheadLogo) {
  return new Response(new Uint8Array(logo.png), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "image/png",
      "X-Crossclause-Logo-Width": String(logo.width),
      "X-Crossclause-Logo-Height": String(logo.height),
      "X-Content-Type-Options": "nosniff",
    },
  })
}
