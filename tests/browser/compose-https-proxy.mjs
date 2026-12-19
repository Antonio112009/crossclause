// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { createSecureServer } from "node:http2"

const [upstreamAddress, keyPath, certPath, portPath] = process.argv.slice(2)
const hopHeaders = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer"]

function endToEndHeaders(headers) {
  const excluded = new Set([...hopHeaders, ...String(headers.connection ?? "").toLowerCase().split(/\s*,\s*/)])
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !name.startsWith(":") && !excluded.has(name)))
}

const proxy = createSecureServer({ key: readFileSync(keyPath), cert: readFileSync(certPath), allowHTTP1: true }, (incoming, outgoing) => {
  let port
  try {
    const address = readFileSync(upstreamAddress, "utf8").trim()
    port = Number(/^127\.0\.0\.1:(\d{1,5})$/.exec(address)?.[1])
  } catch (error) {
    if (error.code !== "ENOENT") throw error
  }
  if (!port || port > 65_535) {
    outgoing.writeHead(502).end()
    return
  }
  const host = incoming.headers[":authority"] ?? incoming.headers.host
  const headers = {
    ...endToEndHeaders(incoming.headers), host, "x-forwarded-host": host, "x-forwarded-proto": "https",
  }
  const upstream = request({ hostname: "127.0.0.1", port, path: incoming.url,
    method: incoming.method, headers }, response => {
    outgoing.writeHead(response.statusCode, endToEndHeaders(response.headers))
    response.pipe(outgoing)
    response.on("error", error => outgoing.destroy(error))
  })
  upstream.on("error", () => {
    if (!outgoing.headersSent) outgoing.writeHead(502)
    outgoing.end()
  })
  outgoing.on("close", () => upstream.destroy())
  incoming.pipe(upstream)
})

proxy.listen(0, "127.0.0.1", () => writeFileSync(portPath, String(proxy.address().port)))
