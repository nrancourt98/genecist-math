# Build context MUST be the repo root (not project/backend/), e.g.:
#   docker build -f project/backend/Dockerfile -t genecist-backend .
# This is required because the backend requires the sibling ../../engine package,
# which must be copied into the image alongside the backend itself.
#
# For BGaming's Harbor, tag with project/backend/package.json's version and pass it in, so the
# build stops if the two differ (the backend logs that version at startup):
#   export VERSION=1.0.1
#   docker build --platform linux/amd64 -f project/backend/Dockerfile --build-arg VERSION -t <image>:$VERSION .

FROM node:lts

WORKDIR /app

COPY project/backend/package*.json ./backend/
ARG VERSION
RUN node -e 'const v = require("./backend/package.json").version, want = process.env.VERSION; if (want && want !== v) { console.error(`VERSION ${want} does not match package.json ${v}`); process.exit(1); }'
RUN npm ci --prefix ./backend

COPY project/engine/ ./engine/
COPY project/backend/ ./backend/

ENV BACKEND_PORT=80
EXPOSE 80

CMD [ "node", "backend/src/index.js" ]
