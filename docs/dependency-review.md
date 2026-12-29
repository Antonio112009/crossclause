[Architecture](architecture.md) · [Contribution workflow](../CONTRIBUTING.md) · [Third-party notices](../THIRD_PARTY_NOTICES.md)

# Dependency review for the editor prototype

Reviewed on 16 December 2026 for the exact versions in the first editor lockfile. The scope is the public source checkout and its local and CI installations. Users install these packages from their upstream distributions. A published binary, bundle or container needs a separate inventory of what it actually ships and evidence that the applicable distribution obligations are met.

| Package | Reviewed use and distribution condition |
| --- | --- |
| caniuse-lite 1.0.30001834 | Next.js consumes browser support data. Preserve attribution, the licence link and modification notices where applicable if a release distributes this data. See the [package](https://www.npmjs.com/package/caniuse-lite/v/1.0.30001834) and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). |
| graceful-fs 4.2.12 | Transitive filesystem helper. Its package contains the Blue Oak licence. Include its required licence notice if redistributed. See the [package](https://www.npmjs.com/package/graceful-fs/v/4.2.12) and [licence](https://blueoakcouncil.org/license/1.0.0). |
| lightningcss 1.33.0 and named native packages at 1.33.0 | Tailwind's toolchain invokes unmodified packages. Check executable-form transfers against section 3.2 and preserve notices and corresponding source access if the tools themselves are shipped. See the [upstream licence](https://github.com/parcel-bundler/lightningcss/blob/master/LICENSE) and [Mozilla distribution guidance](https://www.mozilla.org/en-US/MPL/2.0/FAQ/). |

The exception entries cover the reviewed package versions and the distributions used on the supported runners. Renew an entry only after rechecking the version and distribution scope. Sharp and its native libvips packages are excluded from the editor lockfile while the image optimisation feature is unused.


## DOCX export

The [docx 9.17.0 release](https://github.com/dolanmiu/docx/releases/tag/9.17.0) is the registry's latest stable version checked for this iteration. It supports browser use and Node.js 16 or newer and declares no peer dependencies. The new runtime packages in the lockfile are docx 9.17.0, fflate 0.8.4 and nanoid 6.0.2, all MIT. The exporter is loaded when requested. Preserve their upstream copyright and licence notices with distribution, including browser bundles. The locked @types/node version 26.6.12 also satisfies the package's type dependency.

## PostgreSQL driver

The first server adapter pins pg 8.23.1 and @types/pg 8.23.1, the registry's latest stable versions checked for this iteration. Both declare MIT. The optional pg-native peer is not used. The pinned Node.js 26.15.0 and PostgreSQL 19.0 images passed the real single-client pool test. See the [node-postgres transaction guide](https://node-postgres.com/features/transactions) for the requirement to keep all statements on one checked-out client.

## Authentication

The initial closed sign-in uses Better Auth 1.7.30. The current registry release declares MIT and compatible peers for Next.js 16, React 19 and pg 8. The pinned app, PostgreSQL and Node.js 26 fixture exercise the library's email and password, TOTP, recovery code and database session paths. See the [Better Auth database adapter guide](https://better-auth.com/docs/adapters/postgresql) and [two-factor documentation](https://better-auth.com/docs/plugins/2fa).

## Draft reconciliation

The browser uses `diff` 9.0.0 to compare sequences from two revisions against their shared base. The package was the latest stable npm release on 17 December 2026. It supplies TypeScript declarations and declares no peers. The project exercises it on Node.js 26.15.0 and in Chromium. The [upstream release notes](https://github.com/kpdecker/jsdiff/blob/v9.0.0/release-notes.md#900) describe its modern browser support. The exact [BSD 3-Clause licence](https://github.com/kpdecker/jsdiff/blob/v9.0.0/LICENSE) is included in the [third-party notices](../THIRD_PARTY_NOTICES.md).

## Browser verification

The browser fixture pins `playwright` 1.66.1, the latest stable npm release checked on 18 December 2026, and the matching `playwright-core` 1.66.1. Both declare Apache-2.0 and support Node.js 20 or newer. Playwright has no peer dependencies and manages a compatible Chromium build. The web runtime image excludes both packages. The optional PDF renderer image installs the locked browser packages separately. See the [Playwright 1.66.1 release notes](https://github.com/microsoft/playwright/releases/tag/v1.66.1), [browser installation guide](https://playwright.dev/docs/browsers) and [upstream licence](https://github.com/microsoft/playwright/blob/v1.66.1/LICENSE).

Pnpm recorded release-age exceptions for the exact 1.66.1 versions of Playwright and Playwright Core on their first day. With both packages pinned, the renderer and browser acceptance use matching Chromium binaries. [Debian Liberation fonts](https://packages.debian.org/trixie/fonts-liberation) are pinned to 1:2.1.5-3 in the renderer image. Re-audit the image before distribution.

## First preview container

The local Linux arm64 production image built on 17 December 2026 contains 121 npm package versions. The inspection covered the installed package directories and their accompanying notices. It confirmed the `pg-types` and `pgpass` notices in their packaged READMEs and the `client-only` MIT declaration in the original package metadata. The image retains the licence and README for `caniuse-lite`. The [third-party notices](../THIRD_PARTY_NOTICES.md) record the data attribution and these package details. Playwright is present in the build stage's development install and excluded from the final image. Review the published architecture and its SBOM on release.

## Interface localisation

On 17 December 2026 the npm registry reported `next-intl` 4.17.4 as the latest stable release, with an MIT licence and peers that accept the project's Next.js 16 and React 19 versions. It supplies the App Router request configuration for an account-specific locale on the existing routes. [Exact package release](https://www.npmjs.com/package/next-intl/v/4.17.4) · [Request configuration](https://next-intl.dev/docs/usage/configuration).

The named SWC native archives at 1.16.31 declare `Apache-2.0 AND MIT`. We checked the macOS arm64 and x64 archives and the Linux glibc arm64 and x64 archives. Each includes the Apache licence file and the README with the Node.js MIT notice. Use both notices when redistributing the unmodified packages. The licence exceptions cover those four versions and the compound declaration exactly. [SWC native Linux x64 package](https://www.npmjs.com/package/@swc/core-linux-x64-gnu/v/1.16.31) · [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) · [MIT](https://spdx.org/licenses/MIT.html).

## Next.js 16.5.3

On 17 December 2026 the npm registry reported Next.js 16.5.3 as the latest stable release. Its MIT licence, Node.js 20.9 minimum and React 19 peers accept the project's Node.js 26 and React 19 pins. Next-intl 4.17.4 supports Next.js 16. The Next.js environment package and all eight Next.js SWC platform packages for this release also declare MIT. [Release notes](https://github.com/vercel/next.js/releases/tag/v16.5.3) · [Exact npm package](https://www.npmjs.com/package/next/v/16.5.3).

The release was less than a day old at installation. Pnpm recorded release-age exceptions for the exact 16.5.3 versions of Next.js, its environment package and its eight matching platform packages. The existing Sharp exclusion continues to apply to the pinned Next.js version.

## Editor page thumbnails

On 18 December 2026 npm and the upstream release page identified PDF.js 6.5.438 as the latest stable version. The package declares Apache-2.0, Node.js 22.13 or 24 and later, and no peer dependencies. Pin the browser library and worker together. Load them only when the editor opens page thumbnails for a saved revision. Exclude the optional Node canvas package because the browser draws the thumbnails. Keep the upstream licence with the published bundle and container. [PDF.js release](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438) · [Browser support](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions#which-browsersenvironments-are-supported)

## Enrolment QR code

The two-factor enrolment page uses [uqr 0.1.3](https://github.com/unjs/uqr/tree/v0.1.3), the registry's latest stable version on 25 December 2026. It declares MIT and has no dependencies, peers or install scripts. The browser encodes the authenticator address and draws the modules as SVG, so the setup key stays on the page. Preserve the upstream copyright and licence notice when distributing the application bundle.
