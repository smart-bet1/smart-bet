# syntax=docker/dockerfile:1
# Images of every deployable, one target each: server (api and worker), migrate, web, admin.
#   docker build --target web --build-arg APP_VERSION=$(git rev-parse --short HEAD) .
# Node runs the TypeScript source of api, worker and packages directly (type stripping), so only
# the Next.js apps have a build step.

ARG NODE_IMAGE=node:24-slim

FROM ${NODE_IMAGE} AS base
# Prisma's engines need OpenSSL; slim images lack it.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
# The pnpm version that package.json "packageManager" pins.
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

# The whole workspace, installed: the source of everything below. Packages are downloaded from the
# lockfile alone, so that layer stays cached until dependencies change. The store stays in the
# layer, not in a cache mount: CI keeps layers between runs but not mounts, and --offline needs it.
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --store-dir /workspace-store
COPY . .
RUN pnpm install --frozen-lockfile --offline --store-dir /workspace-store

FROM deps AS build
RUN pnpm --filter @smart-bet/web --filter @smart-bet/admin build

# A workspace of only the packages a target imports, so its image installs nothing else.
FROM deps AS prune-server
RUN pnpm exec turbo prune @smart-bet/api @smart-bet/worker --docker --out-dir /pruned

FROM base AS server
COPY --from=prune-server /pruned/json/ ./
RUN --mount=type=cache,id=pnpm,target=/pnpm-store \
  pnpm install --frozen-lockfile --store-dir /pnpm-store --prod --ignore-scripts
COPY --from=prune-server /pruned/full/ ./
# Generated on install, which skipped scripts here.
COPY --from=deps /repo/packages/core/src/generated packages/core/src/generated
ENV NODE_ENV=production
USER node
# api by default; the worker runs the same image with `node apps/worker/src/main.ts`.
CMD ["node", "apps/api/src/main.ts"]

# `prisma migrate deploy`, run once before each release. The Prisma CLI is a dev dependency.
FROM server AS migrate
USER root
# Adds core's dev dependencies (the Prisma CLI) to the server workspace. Scripts stay off: the
# client is generated already, and generating again would need the root tsconfig, which prune drops.
# Only Prisma's own scripts run, to fetch the schema engine that migrate deploy needs.
RUN --mount=type=cache,id=pnpm,target=/pnpm-store \
  pnpm install --frozen-lockfile --store-dir /pnpm-store --ignore-scripts --filter @smart-bet/core \
  && pnpm --filter @smart-bet/core rebuild @prisma/engines prisma
USER node
CMD ["pnpm", "--filter", "@smart-bet/core", "db:migrate"]

FROM ${NODE_IMAGE} AS next-runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
USER node

FROM next-runtime AS web
ARG APP_VERSION=unknown
ENV APP_VERSION=${APP_VERSION}
COPY --from=build --chown=node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node /repo/apps/web/.next/static apps/web/.next/static
CMD ["node", "apps/web/server.js"]

FROM next-runtime AS admin
COPY --from=build --chown=node /repo/apps/admin/.next/standalone ./
COPY --from=build --chown=node /repo/apps/admin/.next/static apps/admin/.next/static
CMD ["node", "apps/admin/server.js"]
