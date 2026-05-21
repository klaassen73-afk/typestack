# syntax=docker/dockerfile:1.6
#
# Multi-stage Dockerfile for the TypeStack server.
# Build context is the repository root so that ../shared resolves at /app/shared.
#
# Targets:
#   dev   — ts-node-dev hot-reload, source mounted from host
#   prod  — compiled JS, no source mounts, minimal runtime image

# ---------- base ----------------------------------------------------------
FROM node:22-bookworm-slim AS base
WORKDIR /app/server
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential \
      libcairo2-dev \
      libpango1.0-dev \
      libjpeg-dev \
      libgif-dev \
      librsvg2-dev \
      python3 \
      pkg-config \
      ca-certificates \
      curl \
  && rm -rf /var/lib/apt/lists/*

# ---------- dev (hot-reload) ---------------------------------------------
FROM base AS dev
COPY server/package.json ./
RUN npm install
COPY shared /app/shared
EXPOSE 3001
CMD ["npx", "ts-node-dev", "--respawn", "--transpile-only", "src/index.ts"]

# ---------- build (compile TS) -------------------------------------------
FROM base AS build
COPY server/package.json ./
RUN npm install
COPY server/tsconfig.json ./
COPY server/src ./src
COPY server/migrations ./migrations
COPY shared /app/shared
RUN npm run build

# ---------- prod (runtime only) ------------------------------------------
FROM node:22-bookworm-slim AS prod
WORKDIR /app/server
RUN apt-get update && apt-get install -y --no-install-recommends \
      libcairo2 \
      libpango-1.0-0 \
      libjpeg62-turbo \
      libgif7 \
      librsvg2-2 \
      ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/package.json ./package.json
COPY --from=build /app/server/migrations ./migrations
COPY --from=build /app/shared /app/shared
EXPOSE 3001
CMD ["node", "dist/index.js"]
