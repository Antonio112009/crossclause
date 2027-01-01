// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto'

export function requirementSections(raw) {
  return raw.replaceAll('\r\n','\n').split(/^### (?=[A-Z]+-\d{3} · )/m)
    .slice(1).map(s => s.replace(/\n<a id="[^"]+"><\/a>\s*$/, '').trim())
}

export function requirementText(section) {
  const title = section.split('\n')[0].split(' · ').slice(3).join(' · ')
  const content = section.slice(section.indexOf('\n')).replace(/^\*\*Evidence\.\*\* .*$/gm,'').trim()
  return title+'\n'+content
}

export function requirementDigest(section) {
  return createHash('sha256').update(requirementText(section)).digest('hex')
}
