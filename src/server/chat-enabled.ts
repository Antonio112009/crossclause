// SPDX-License-Identifier: AGPL-3.0-only
export function documentConversationsEnabled() {
  return process.env.CROSSCLAUSE_LOCAL_CHAT === "1"
}
