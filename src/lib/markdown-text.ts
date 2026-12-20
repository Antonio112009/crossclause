// SPDX-License-Identifier: AGPL-3.0-only
export function markdownText(value: string) {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\\<>\[\]()*_~|&:`]/g, "\\$&")
}
