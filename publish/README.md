# Publishing to BGaming

BGaming takes two images, pushed to their Harbor registry under `ex_rabbit_gaming/genecist/`:

| Image | Built from | Published |
|---|---|---|
| `backend` | `project/backend/Dockerfile`, this repo | `1.0.1` + `latest`, 2026-12-11, commit 909bc5f (BGaming QA patch: one play call per regular spin, BGaming feature keys, version log, `init` → `math_version`); digest `sha256:bcbfc18362bc…`<br>`1.0.0`, 2026-10-28, commit 0ff36a4 |
| `frontend` | `publish/frontend/frontend.Dockerfile`, the frontend dev's source | `1.0.3` + `latest`, 2026-11-18, the frontend repo's Dockerfile at `bg-gaming-preparation` 9b93cd0 (replay); digest `sha256:61b293ba65fe…`<br>`1.0.2`, 2026-11-17, the frontend repo's own Dockerfile at BlondeRabbit/genecist `bg-gaming-preparation` 8e9371c (patch merged, none applied); digest `sha256:e37a42aef2ad…`<br>`1.0.1`, 2026-11-11, source received 2026-11-11 + `frontend/bgaming-launch-params.patch`; digest `sha256:7e3897d7f77b…`<br>`1.0.0`, 2026-10-28, source received 2026-10-23 + the same patch |

Both are built for `linux/amd64`. Bump the version tag for every new push; don't overwrite a published one.

Every release is also pushed as `latest`: BGaming's PUB-rabbitstage environment watches it to update the
container (the frontend since 1.0.3, 2026-11-18; the backend from 1.0.1). Tag the same build with both,
push both, and give BGaming the version and digest for acceptance: their requirements say not to use
`latest` as the only identifier. If Harbor ever refuses to move `latest`, the project has tag
immutability on and BGaming needs to exempt `latest`.

**Versions.** Each image's version is its `package.json` `"version"`: `project/backend/package.json` here,
the root `package.json` in the frontend repo. Bump it in the release commit, and tag the image with it.
QA reads it to tie reports to a build:

- frontend (from 1.0.4): `Game Version: x.y.z` in the browser console at load, and `Game version: x.y.z`
  at the end of the Rules page's general rules;
- backend (from 1.0.1): `Genecist backend x.y.z started on port 80...` in the container log.

Both Dockerfiles take `--build-arg VERSION` and stop the build if it isn't the `package.json` version.

```powershell
docker login harbor.publishing.bgaming-system.com -u 'robot$ex_rabbit_gaming+team'   # single quotes: $ex_... must not expand
$R = "harbor.publishing.bgaming-system.com/ex_rabbit_gaming/genecist"

# backend, from this repo's root (the build copies project/engine as well as project/backend)
$env:VERSION = "<project/backend/package.json version>"
docker build --platform linux/amd64 -f project/backend/Dockerfile --build-arg VERSION -t "$R/backend:$env:VERSION" -t "$R/backend:latest" .
docker push "$R/backend:$env:VERSION"
docker push "$R/backend:latest"

# frontend, from the frontend repo's root (its own Dockerfile)
$env:VERSION = "<package.json version>"
docker build --platform linux/amd64 --build-arg VERSION -t "$R/frontend:$env:VERSION" -t "$R/frontend:latest" .
docker push "$R/frontend:$env:VERSION"
docker push "$R/frontend:latest"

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

The frontend dev hasn't merged it yet: the 2026-11-11 source still had the dev URL and token, so 1.0.1
was built from a copy with the patch applied again. Check every new delivery for
`genecist.nicrancourt.ca` and `TOKEN` in `src/packages/bgaming/src/bgaming-constants.ts` before building.

On 2026-11-16 the patch and a root `Dockerfile`/`.dockerignore` (the same build as
`frontend.Dockerfile`) went to the frontend repo, BlondeRabbit/genecist, as branch `docker-publishing`
(from `bg-gaming-preparation` at a03f11c), for the frontend dev to merge. The dev merged it, and from 1.0.2 (2026-11-17) the frontend is
built from the repo root with `docker build --platform linux/amd64 -t <image>:<tag> .` and no patch.
Still check each delivery: `.env` must not set `VITE_API_URL` to anything but `/api` (or leave it
unset), since Vite bakes it into the bundle.

Local dev with the patch: open the game with `?token=<dev token>` and proxy `/api` to a runner in
`vite.config.ts`, e.g. `server: { proxy: { '/api': { target: '<runner url>', changeOrigin: true } } }`.

## Request schema

BGaming validates every `play` request's `req` object (what the frontend sends, before the runner
passes it to our backend) against a JSON Schema each studio supplies; an invalid `req` gets error
51100 (BGaming security-audit ticket, 2026-12-15). Ours is
[`request-schema/genecist-play-req.schema.json`](request-schema/genecist-play-req.schema.json),
draft-07 like the schemas runner_cli's own generator writes, with one `oneOf` branch per request
type:

| Branch | `req` | Sent for |
|---|---|---|
| `Spin` | `bet`, `bet_type`: `bet` / `freebet` | a regular spin, a free bet spin, and the call that settles a round with free spins |
| `BonusBuy` | `bet`, `bet_type`: `bet` only, `purchased_feature`: `bonus_buy` / `high_freespin_buy` | the first call of a bought bonus |
| `ChanceSpin` | `bet`, `bet_type`: `bet` only, `purchased_feature`: `freespin_chance` / `bonus_chance` | every spin while Mutation Spins or the Ante Bet is on |

A paid feature can't be combined with a casino free bet, so only `Spin` accepts `freebet` (BGaming's
review, 2026-12-16: their engine rejects the combination). The frontend never sends it: starting
free bets switches a chance mode off and hides the buy and ante controls.

Every object is closed (`additionalProperties: false`), every field is described, strings have
`maxLength`, and `bet` is an integer from 1 to 2^53-1 (the runner checks the actual bet limits).
Checked with runner_cli 214b0d9e, whose admin UI has a request-schema page (`/schema` on port
4000) and whose config takes `game.request_schema: <file>`:

- its linter: "Strictness checks passed", no warnings;
- loaded into the runner, it passes every request type end to end, and answers 51100 to
  `bet_mode`, undeclared fields, unknown `bet_type` or feature keys, legacy names, and a missing
  or negative bet.

`tests/contract/requestSchema.test.js` keeps it honest: the rules above, the requests the
frontend sends, malformed ones, and the backend's feature keys against the schema's. Change the
schema together with the backend whenever `req` changes, and send BGaming the new file.

Frontend 1.0.6 (2026-12-15) is the first whose requests all pass it. 1.0.5 sent the Ante Bet as
`req.bet_mode`, which the schema refuses; 1.0.6 sends it as `purchased_feature: "bonus_chance"`.
