# Publishing to BGaming

BGaming takes two images, pushed to their Harbor registry under `ex_rabbit_gaming/genecist/`:

| Image | Built from | Published |
|---|---|---|
| `backend` | `project/backend/Dockerfile`, this repo | `1.0.0`, 2026-10-28, commit 0ff36a4 |
| `frontend` | `publish/frontend/frontend.Dockerfile`, the frontend dev's source | `1.0.0`, 2026-10-28, source received 2026-10-23 + `frontend/bgaming-launch-params.patch` |

Both are built for `linux/amd64`. Bump the tag for every new push; don't overwrite a published one.

```powershell
docker login harbor.publishing.bgaming-system.com -u 'robot$ex_rabbit_gaming+team'   # single quotes: $ex_... must not expand

# from this repo's root (the build copies project/engine as well as project/backend)
docker build --platform linux/amd64 -f project/backend/Dockerfile -t harbor.publishing.bgaming-system.com/ex_rabbit_gaming/genecist/backend:<tag> .

# from this repo's root, pointing at the frontend source folder
docker build --platform linux/amd64 -f publish/frontend/frontend.Dockerfile -t harbor.publishing.bgaming-system.com/ex_rabbit_gaming/genecist/frontend:<tag> <frontend source dir>

docker push harbor.publishing.bgaming-system.com/ex_rabbit_gaming/genecist/backend:<tag>
docker push harbor.publishing.bgaming-system.com/ex_rabbit_gaming/genecist/frontend:<tag>
docker logout harbor.publishing.bgaming-system.com
```

Any change under `project/engine/` voids the math certification (`docs/certification/`); re-certify before
publishing a backend built from it.

## Frontend patch

The frontend source as received talked to our self-hosted dev server with a fixed dev token.
`frontend/bgaming-launch-params.patch` (apply with `git apply` in the frontend repo) makes it follow
BGaming's contract instead, as their sample frontend does:

- `API_URL` is `/api`: BGaming serves its runner at `/api` on the game's own domain.
- The session token comes from the launch URL (`?token=`).
- `@xmldom/xmldom` (bundled by pixi.js) goes 0.8.13 -> 0.8.15, fixing a high-severity `npm audit` advisory.

Local dev with the patch: open the game with `?token=<dev token>` and proxy `/api` to a runner in
`vite.config.ts`, e.g. `server: { proxy: { '/api': { target: '<runner url>', changeOrigin: true } } }`.
