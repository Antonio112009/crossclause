// SPDX-License-Identifier: AGPL-3.0-only

// Keep decimal fractions and comma, point or space grouped thousands intact.
export const dealNumbers = /\p{N}+(?:[.,]\p{N}+|[ \u00a0\u202f]\p{N}{3}(?!\p{N}))*/gu

// Index the boundaries strictly inside each figure once. An excerpt may
// occur many times, some of them as part of a longer number.
export function numberInteriors(text: string) {
  const split = new Uint8Array(text.length + 1)
  for (const match of text.matchAll(dealNumbers)) split.fill(1, match.index + 1, match.index + match[0].length)
  return split
}
