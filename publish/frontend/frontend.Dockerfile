# Genecist frontend (Vite + PixiJS), built the way BGaming's sample frontend is: compile with
# Node, then serve the static dist/ from nginx on port 80. The build context is the frontend
# source folder (the frontend dev's repo, not this one), so this file can live outside it:
#   docker build --platform linux/amd64 -f publish/frontend/frontend.Dockerfile <frontend source dir>
# BuildKit reads frontend.Dockerfile.dockerignore (next to this file) for that context.

FROM node:lts AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# prerelease: copy provider art + AssetPack (images, wav -> mp3) + localization keys;
# release: tsc type check + vite build -> dist/
RUN npm run release

FROM nginx:stable

COPY --from=builder /app/dist/ /usr/share/nginx/html/
