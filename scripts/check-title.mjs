// SPDX-License-Identifier: AGPL-3.0-only
export const conventional = /^(?:feat|fix|perf|docs|test|ci|chore|refactor|build|style)(?:\([a-z0-9][a-z0-9._/-]*\))?!?: \S[^\r\n]*$/u

if (import.meta.main && !conventional.test(process.env.PR_TITLE ?? '')) {
  console.error('Use a Conventional Commit title such as feat(editor): link clauses or fix!: remove an obsolete field')
  process.exitCode = 1
}
