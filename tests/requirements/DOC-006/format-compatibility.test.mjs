// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import test from "node:test"

const repository = new URL("../../../", import.meta.url)
const snapshotPrint = "src/app/workspace/[organisationId]/projects/[projectId]/contracts/[contractId]/versions/[snapshotId]/print/"
const inputs = [
  "pnpm-lock.yaml",
  "scripts/run-pdf-renderer.mjs",
  "src/lib/clause-hierarchy.ts",
  "src/lib/contract.ts",
  "src/lib/docx.ts",
  "src/lib/letterheads.ts",
  "src/lib/print-document.ts",
  "src/server/client-snapshot.ts",
  snapshotPrint + "content/route.ts",
  snapshotPrint + "pdf/route.ts",
  snapshotPrint + "word/route.ts",
  "tests/requirements/DOC-006/long-table-browser.mjs",
  "tests/requirements/DOC-006/report-browser.mjs",
]

export function formatComparisonFingerprint() {
  const hash = createHash("sha256")
  for (const path of inputs) {
    hash.update(path).update("\0").update(readFileSync(new URL(path, repository))).update("\0")
  }
  return hash.digest("hex")
}

test("DOC-006 LibreOffice and the client PDF preserve the tested snapshot and multi-page table", () => {
  const evidence = JSON.parse(readFileSync(new URL("format-comparison.json", import.meta.url), "utf8"))
  const requirement = readFileSync(new URL("spec.sha256", import.meta.url), "utf8").trim()
  assert.match(requirement, /^[0-9a-f]{64}$/)
  assert.equal(evidence.requirementSha256, requirement)
  assert.match(evidence.sourceCommit, /^[0-9a-f]{40}$/)
  assert.match(evidence.sourceTree, /^[0-9a-f]{40}$/)
  assert.equal(evidence.sourceInputsSha256, formatComparisonFingerprint(), "Recheck formats after export inputs change")
  assert.equal(new Date(evidence.reviewedAt).toISOString(), evidence.reviewedAt)
  assert(Date.parse(evidence.reviewedAt) <= Date.now())
  assert.match(evidence.libreOffice, /^LibreOffice(?:Dev)? [0-9.]+/)

  const { snapshot, table } = evidence
  assert.equal(snapshot.revision, 2)
  assert.equal(snapshot.wordPages, 1)
  assert.equal(snapshot.pdfPages, 1)
  assert.equal(snapshot.pdfPreviewLinks, 2)
  assert(snapshot.wordLinks >= 2)
  assert.equal(snapshot.textAndFootnotePresent, true)
  assert.equal(snapshot.privateTextAbsent, true)
  assert.match(snapshot.pdfPreviewImageSha256, /^[0-9a-f]{64}$/)
  assert.equal(snapshot.pdfDownloadImageSha256, snapshot.pdfPreviewImageSha256)
  assert.deepEqual(table, { wordPages: 3, pdfPages: 3, wordEntries: 60, pdfEntries: 60 })
})
