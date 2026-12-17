# SPDX-License-Identifier: AGPL-3.0-only
FROM docker.io/library/node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS tools
WORKDIR /app
RUN npm install --global --ignore-scripts --no-audit --no-fund pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM tools AS production-dependencies
RUN pnpm install --prod --frozen-lockfile

FROM production-dependencies AS build
ENV CI=1 NEXT_TELEMETRY_DISABLED=1
RUN pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
COPY tsconfig.json postcss.config.mjs next.config.ts ./
COPY src ./src
RUN pnpm build

FROM docker.io/library/node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build --chown=node:node /app/.next ./.next
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY scripts/provision-owner.ts scripts/run-integrity-worker.ts ./scripts/
COPY src/server ./src/server
COPY src/lib ./src/lib
COPY deploy/start.sh ./deploy/start.sh
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "/app/deploy/start.sh"]
CMD ["web"]
