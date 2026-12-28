# Build context MUST be the repo root (not project/backend/), e.g.:
#   docker build -f project/backend/Dockerfile -t genecist-backend .
# This is required because the backend requires the sibling ../../engine package,
# which must be copied into the image alongside the backend itself.
#
# For BGaming's Harbor, tag with project/backend/package.json's version and pass it in, so the
# build stops if the two differ (the backend logs that version at startup):
#   export VERSION=1.0.1
#   docker build --platform linux/amd64 -f project/backend/Dockerfile --build-arg VERSION -t <image>:$VERSION .
#
# Base image: node:lts-slim, and the final image has no npm (from 1.1.3). The full node:lts image
# that BGaming's sample uses carries compilers, ImageMagick, kernel headers and more that the
# backend never runs, and they made up nearly all of Harbor's vulnerability report (Trivy 0.75.0
# on 1.1.2: 5,696 findings, 8 Critical, 679 High; on this image: 235, none Critical, 52 High,
# 2026-12-28). npm and npx are only needed to install the dependencies, in the first stage.

FROM node:lts-slim AS deps

WORKDIR /app

COPY project/backend/package*.json ./backend/
ARG VERSION
RUN node -e 'const v = require("./backend/package.json").version, want = process.env.VERSION; if (want && want !== v) { console.error(`VERSION ${want} does not match package.json ${v}`); process.exit(1); }'
RUN npm ci --prefix ./backend --omit=dev

FROM node:lts-slim

RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /app

COPY --from=deps /app/backend/node_modules ./backend/node_modules
COPY project/engine/ ./engine/
COPY project/backend/ ./backend/

ENV BACKEND_PORT=80
EXPOSE 80

CMD [ "node", "backend/src/index.js" ]
