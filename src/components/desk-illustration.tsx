// SPDX-License-Identifier: AGPL-3.0-only
/** A folded contract and its counterpart, drawn in the workspace palette. */
export function DeskIllustration() {
  return <svg className="desk-illustration" aria-hidden="true" viewBox="0 0 300 128" fill="none">
    <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
      {Array.from({ length: 10 }, (_, i) =>
        <path key={i} opacity={0.12 + i * .025} d={`M${6 + i * 7} 115 147 ${21 + i * 3} 295 ${91 - i * 4}`} />)}
      <g transform="translate(158 8) rotate(13 44 55)">
        <rect width="83" height="106" rx="5" fill="var(--selection)" />
        <path d="M12 19h58M12 26h45M12 33h55M12 56h58M12 63h39M12 70h52" opacity=".55" />
      </g>
      <g transform="translate(93 11) rotate(-9 42 54)">
        <path d="M4 0h59l22 22v82a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z" fill="var(--background)" />
        <path d="M63 0v22h22" fill="var(--selection)" />
        <path d="M13 21h29" strokeWidth="4" />
        <path d="M13 36h58M13 43h49M13 50h58M13 63h58M13 70h38M13 95h58" opacity=".55" />
        <path d="M16 91q19-22 12-6t8-1q-2 8 8 3t21 1" strokeWidth="1.6" />
      </g>
      <circle cx="206" cy="90" r="17" fill="var(--primary)" />
      <path d="m199 90 5 5 10-11" stroke="var(--on-primary)" strokeWidth="2.5" />
    </g>
  </svg>
}
