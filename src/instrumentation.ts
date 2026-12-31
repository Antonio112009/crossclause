// SPDX-License-Identifier: AGPL-3.0-only
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build" &&
      process.env.CROSSCLAUSE_LOCAL_CHAT === "1" && process.env.CROSSCLAUSE_DATABASE_URL) {
    const { startBackgroundWorker } = await import("./server/background-worker")
    startBackgroundWorker()
  }
}
