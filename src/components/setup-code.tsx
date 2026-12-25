// SPDX-License-Identifier: AGPL-3.0-only
import { encode } from "uqr"

/** Draw the authenticator address on this device. It carries the setup key, so it never leaves the page. */
export function SetupCode({ uri, label }: { uri: string; label: string }) {
  const { data, size } = encode(uri, { ecc: "M", border: 4 })
  const modules = data.flatMap((row, y) => row.flatMap((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : [])).join("")
  return <svg className="entry-qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
    <rect width={size} height={size} fill="#fff" />
    <path d={modules} fill="#000" />
  </svg>
}
