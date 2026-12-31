# Publishing to BGaming

BGaming takes two images, pushed to their Harbor registry under `ex_rabbit_gaming/genecist/`:

| Image | Built from | Published |
|---|---|---|
| `backend` | `project/backend/Dockerfile`, this repo | `1.1.3` + `latest`, 2026-12-28, commit 818cc1c (branch `backend-slim`, merged to `main`); digest `sha256:3146979d0e25…`. Two changes, payouts unchanged. **Slim base image:** `node:lts-slim` without npm in the final image, which takes Harbor's Trivy report from 5,696 findings (8 Critical, 679 High, on 1.1.2) to 235 (0 Critical, 52 High, none with a Debian fix yet; Trivy 0.75.0, 2026-12-28); 262 MB instead of 1.3 GB. The image has no npm or curl. **Shown wins stop at the max win:** the spin that reaches 10,000x has its line wins cut to what's left under the cap, so its `winInfo`, `setWin` and `setTotalWin` and a frontend adding up `setWin` no longer go past 10,000x (they reached over 10,400x on some rounds). Old and new engine pay identically on 336 preset rounds and 320,000 seeded rounds (352 capped), so the certification stands and the cheat presets are unchanged. Works with frontends 1.0.10 and 1.0.11. Image check: the image's 40 source files byte-identical to the commit, `node_modules` identical to 1.1.2's, all 10 mode × profile combinations against a fake RNG with 600 buys per buy mode and profile and no errors (152 compacted), `init` → `math_version` 1.1.3, `god_data` ignored, audit 0 (on the lockfile, since the image has no npm); through runner_cli 214b0d9e, the "Free Spins - Max Win during Switch Spins" preset came back compact (29.5 KB), its `setWin` adding up to exactly 10,000x and nothing over the cap, and paid 10,000x.<br>`1.1.2` (was `latest` until 2026-12-28), 2026-12-24, commit 3888834 on branch `compact-rounds`; digest `sha256:690a52a71bb3…`. A `play` response that would be over 80 KB carries its round in the compact form (see "Compact rounds" below), so the Max Win rounds and the longest bonuses fit the runner's 100 KB limit. Needs a frontend with `genecist-compact-events.ts` (1.0.10 as we built it, below); it was pushed after it. Engine unchanged since 85407cb: the certification stands. Image check: all 10 mode × profile combinations against a fake RNG, 600 buys per buy mode and profile with no errors (144 of them compacted, none over the limit), `init` → `math_version` 1.1.2, `god_data` ignored, audit 0.<br>`1.1.1` (was `latest` until 2026-12-24), 2026-12-18, commit 07bb89d on `main`; digest `sha256:332f58a55b60…`. **Certified** in every mode at both RTP profiles: the engine is commit 85407cb's (bonus and super strips re-centred), certified by the runs of `docs/certification/2026-12-15_015903b.md` (base, ante, feature spins) and `2026-12-16_85407cb.md` (bonus 96.116% / 94.013%, super 96.108% / 94.009%). Also fixes a bug in every earlier backend: a round that needed more RNG numbers than the backend prefetches (800 for a bought bonus, 600 otherwise) failed with "prefetched RNG buffer exhausted", which the runner shows as error 51300. That hit about 2% of Regular Bonus buys on 1.1.0 (0.25% on 1.0.1), about 0.08% of Super buys, and 1 in 5,000 to 20,000 other rounds. The backend now fetches more and resolves the round again over the same numbers, so it ends as it would on an unlimited stream; the engine is unchanged. Image check: all 10 mode × profile combinations against a fake RNG, 600 buys per buy mode and profile with no errors, `init` → `math_version` 1.1.1, `god_data` ignored, audit 0. The cheat presets are the same as for 1.1.0 (`presets/genecist-presets.json`).<br>`1.1.0` (was `latest` until 2026-12-18), 2026-12-15, commit 015903b on branch `math-no-wild-multipliers` (wild multipliers removed: wilds only substitute; free spins re-tuned; paytable and base game unchanged); digest `sha256:4050792ead8d…`. **Not certified**: pushed at the user's call so QA can test the multiplier change. The certification run of 2026-12-13 to 2026-12-15 on this commit measured bonus 95.942% (96 profile) and 93.890% (94), and super 94.127% (94), each just outside its window; base, ante, feature spins and super at 96 were inside. The re-centred math follows as `1.1.1`. The cheat presets were regenerated for this math and need re-importing.<br>`1.0.1` (was `latest` until 2026-12-15), 2026-12-11, commit 909bc5f (BGaming QA patch: one play call per regular spin, BGaming feature keys, version log, `init` → `math_version`); digest `sha256:bcbfc18362bc…`<br>`1.0.0`, 2026-10-28, commit 0ff36a4 |
| `frontend` | `publish/frontend/frontend.Dockerfile`, the frontend dev's source | `1.0.13` + `latest`, 2026-12-30, the frontend repo's Dockerfile on BlondeRabbit/genecist `master` b62596a (the dev's `v1.0.13` commit 10254aa plus an "update locales" commit) **with `frontend/compact-rounds.patch`**, committed as 0ea81ac on our local branch `genecist-compact` (not pushed to GitHub; 1.0.12's commit is kept as the local tag `harbor-frontend-1.0.12`). Digest `sha256:bcd2d0e4d579…`. Works with backends 1.1.2 and 1.1.3. `play` requests are unchanged from 1.0.6 (the API client is 1.0.12's). New from the dev: **a max win notice** when a round reaches the win cap, shown from the round's `wincap` event (`{"type":"wincap","amount":1000000}`, which every backend sends on a capped spin; the compact format passes it unchanged), and its amount converted like any other win (BGPP-1916); the free spins counter reads the spin number and total from the round, so a retrigger goes 4/10 → 4/14 and an upgrade starts over (BGPP-1916); **free bets** (BGPP-1901): after a round with free spins the game shows how many free bets are left, and a session that opens into an unfinished round skips the free bets notice. The used count itself still goes up only at round close (`docs/bgaming-compliance.md`, FreeBets); sound on an iPhone set to silent (BGPP-1888); the Autoplay rules section bulleted only between its first and last lines (BGPP-1878); translated texts updated. Image check: 285 files (1.0.12's plus `assets/locales/en/en.json`: an old English text file the dev deleted in September, added back by the "update locales" commit; the game loads only `locale.common.en` and `locale.game.en`, so it's never read), 25 mp3, no leaks or mock data, the decoder and the max win notice in the bundle, version `1.0.13`, audit 0, serve 200. Not checked in a browser: QA should play a Max Win preset and see the notice show 10,000x. Still open for the dev: the 0.00% RTP fallback (`src/game/main-game.ts`); `package-lock.json` at `1.0.6`; the stray `en.json`.<br>`1.0.12` (was `latest` until 2026-12-30), 2026-12-28, the frontend repo's Dockerfile on BlondeRabbit/genecist `master` 1028e57 (the dev's `v.1.0.12` commit 36d1301 plus the merged "Update Locales" pull request #3) **with `frontend/compact-rounds.patch`**, committed as a0fec4a on our local branch `genecist-compact` (not pushed to GitHub; kept as the local tag `harbor-frontend-1.0.12`). Digest `sha256:cc89ca4bcbf2…`. Works with backends 1.1.2 and 1.1.3. `play` requests are unchanged from 1.0.6 (the API client and the round flow are 1.0.11's). New from the dev: the free spins upgrade from Regular to Super now gets its own intro, since the game now reads the Regular mode as `'R'`, which is what the backend sends (1.0.11 expected `'B'`, so it never saw an upgrade), and the upgrade intro reads "Remaining free spins are reset to 10", as the engine does (BGPP-1906, BGPP-1907); translated texts for every locale, with a `_real`/`_social` word pair where the language inflects the word (BGPP-1907, "Update Locales"); the rules page no longer has the "expected return is calculated over many plays…" and "settled according to the amount received from the Remote Game Server…" lines (BGPP-1910); a tap anywhere on the Ante Bet panel switches it, and its text is larger (BGPP-1874); "Don't stop on pop-ups" and "stop on bonus win" cancel each other again (BGPP-1917); the screen may sleep only while the game is idle (BGPP-1902); a replay opens muted (BGPP-1883). Image check: 284 files (the same as 1.0.11), 25 mp3, no leaks or mock data, the decoder in the bundle, the new locale texts in the bundle, version `1.0.12`, audit 0, serve 200. Still open for the dev: the 0.00% RTP fallback (`src/game/main-game.ts`); `package-lock.json` at `1.0.6`; the free bets counter only counts a round once it ends, so it lags during free spins (`docs/bgaming-compliance.md`, FreeBets).<br>`1.0.11` (was `latest` until 2026-12-28), 2026-12-27, the frontend repo's Dockerfile on BlondeRabbit/genecist `master` af39801 (the dev's `v.1.0.11` commit) **with `frontend/compact-rounds.patch`**, committed as cacd4e5 on our local branch `genecist-compact` in the clone at `S:\BGAMING\genecist-frontend` (not pushed to GitHub; kept as the local tag `harbor-frontend-1.0.11` since the branch moved on). Our 1.0.10 i18n patch is no longer needed: the dev removed `applyOverrides` and its call, and the social wording now comes from `{(real)|(social)}` groups in the locale texts (social sessions read "Get Features" for "Buy Features"; regional locales such as `en-US-SOCIAL` get the full social wording). Digest `sha256:4837192a80a4…`. `play` requests are unchanged from 1.0.6 (the API client is 1.0.10's apart from our patch). Also new from the dev: free bets send their summary to the HUD (BGPP-1918); the "don't stop on pop-ups" autoplay option reworked (BGPP-1917); button sounds on more controls, no new sound files (BGPP-1903); other BGPP tickets (1874, 1877, 1890, 1892, 1905, 1906, 1908). Image check: 284 files, 25 mp3, no leaks or mock data, the decoder in the bundle, version `1.0.11`, audit 0, serve 200. Still open for the dev: the 0.00% RTP fallback (`src/game/main-game.ts`); `package-lock.json` at `1.0.6`.<br>`1.0.10` (was `latest` until 2026-12-27), 2026-12-24, the frontend repo's Dockerfile on the dev's delivery `genecist-fe-1.0.10` (not on GitHub) **with two patches of ours**: `frontend/compact-rounds.patch` (the compact rounds decoder, for backend 1.1.2) and `frontend/1.0.10-i18n-apply-overrides.patch`. The second is needed because the delivery didn't build: `main-game.ts` calls `i18n.applyOverrides('social')`, which existed nowhere, so the dev's own `tsc` stopped the build. Our stand-in lays the active locale's `social` block over its texts, so a social session in English reads the social wording (27 texts: Feature for Bonus, Win Table for Paytable, play amount, coins); other locales have no such block and keep theirs. Digest `sha256:07d8b507e709…`. `play` requests are unchanged from 1.0.6. New from the dev: the rules page in sections (About, How to Play, Autoplay, Features, Spin Results, Settings, RTP, RNG, Additional Information); the social wording above; a `setWin` per paying board is added up; a moment to read the last free spin's total before the summary; autoplay stops on the trigger spin when asked to stop on a bonus (a BGaming requirement) and checks the balance only once a round is over; the screen kept awake on phones and tablets (Wake Lock); the game kept inside the safe area (notch, home indicator). Image check: 284 files (the same as 1.0.9), 25 mp3, no leaks or mock data, both patches in the bundle, audit 0, serve 200. Still open for the dev: the 0.00% RTP fallback; `package-lock.json` at `1.0.6`; replace our `applyOverrides` with theirs if it differs.<br>`1.0.9` (was `latest` until 2026-12-24), 2026-12-22, the frontend repo's Dockerfile on the dev's delivery `genecist-fe-1.0.9` (not on GitHub); digest `sha256:c2429fe73d33…`. `play` requests are unchanged from 1.0.6. New: the Ante Bet or Mutation Spins, if the player left it on, is switched back on at the next launch (not when the session opens with free bets or doesn't offer that mode); fullscreen on iPad too, and a tap after leaving fullscreen goes back to it (Android and iPad); a loading bar on the "POWERED BY" loader; a win amount that would stick out past the reels' left edge is moved in; long splash texts shrink to fit; new home, paytable and mobile bet button art. Still open for the dev: the 0.00% RTP fallback and `package-lock.json` at `1.0.6`, as in 1.0.8.<br>`1.0.8` (was `latest` until 2026-12-22), 2026-12-21, the frontend repo's Dockerfile on the dev's delivery `genecist-fe-1.0.8` (not on GitHub); digest `sha256:93c0c90b9661…`. `play` requests are unchanged from 1.0.6. New: a Home button that leaves for `init`'s `urls.return_url` (in the casino's window; hidden when there's none); the free-spin running total carries over from spin to spin, main-game win included; a replay adds its win to the balance at the end; an autoplay the player can't afford starts and its first round shows the insufficient-funds warning, and its stop amounts have no 500 cap; while the Ante Bet or Mutation Spins is on, the bet controls show the price per spin; a "Future spins" notice when free rounds end; the landscape slot scale is capped at 1.3. Still open for the dev: the rules page shows 0.00% RTP when `rtp` and `displayed_rtp` are both `null` and on replays; `package-lock.json` still says `1.0.6`.<br>`1.0.7` (was `latest` until 2026-12-21), 2026-12-17, the frontend repo's Dockerfile on the dev's delivery `genecist-feb17th-fe` (not on GitHub); digest `sha256:c88d321409ee…`. `play` requests are unchanged from 1.0.6. New: replays start without a summary dialog, play when the player presses spin, then show a "Replay end" notice; a free-rounds counter in the HUD; the win counts up line by line; the currency symbol (else code) follows the amount; volume levels are remembered between visits; fullscreen on the first tap on Android; the rules page quotes `config.displayed_rtp`, else `config.rtp`; a dev-only mock API (`npm run dev:mock`, not in the image). Pushed at the user's call with a known issue for the dev: when `rtp` and `displayed_rtp` are both `null` (BGaming's "use default"), and on every replay, the rules page shows an RTP of 0.00% instead of the 96% default. `package-lock.json` still says `1.0.6`.<br>`1.0.6` (was `latest` until 2026-12-17), 2026-12-15, the frontend repo's Dockerfile on the dev's delivery `genecist-dec15th-fe` (not on GitHub; `master` was still 39c6746 on 2026-12-15); digest `sha256:68fb8594e3b8…`. Fixes the three 1.0.5 issues: the Ante Bet goes out as `purchased_feature: "bonus_chance"`; the game offers only the modes in `init`'s `purchased_features` (no ante panel, buy card or rules entry for the others); `package.json` is `1.0.6` and both versions are shown. Its paytable matches the 1.1.0 engine. Also new: the stake leaves the balance when the spin starts and the win arrives when the round ends; the bet and mute setting are remembered between visits; a "Powered by" BGaming loading screen; mobile layout fixes. Its `play` `req` carries only `bet`, `bet_type` and, on a feature round, `purchased_feature`.<br>`1.0.5` (was `latest` until 2026-12-15), 2026-12-14, the frontend repo's Dockerfile on the dev's delivery `genecist-dec14-v1.0.5` (BlondeRabbit/genecist `master` 39c6746 plus 17 changed files and one new file, not on GitHub as of 2026-12-14): BGaming feature keys, engine paytable, math version in the console and on the paytable page; digest `sha256:4a4692ff24a0…`. Pushed as delivered at the user's call, with known issues for the dev: the Ante Bet goes out as `req.bet_mode` rather than `purchased_feature`, so the backend plays it as a base spin; the ante switch ignores `purchased_features`; `package.json` is still `0.0.0` and the frontend's own version isn't shown. No 1.0.4 was pushed.<br>`1.0.3` (was `latest` until 2026-12-14), 2026-11-18, the frontend repo's Dockerfile at `bg-gaming-preparation` 9b93cd0 (replay); digest `sha256:61b293ba65fe…`<br>`1.0.2`, 2026-11-17, the frontend repo's own Dockerfile at BlondeRabbit/genecist `bg-gaming-preparation` 8e9371c (patch merged, none applied); digest `sha256:e37a42aef2ad…`<br>`1.0.1`, 2026-11-11, source received 2026-11-11 + `frontend/bgaming-launch-params.patch`; digest `sha256:7e3897d7f77b…`<br>`1.0.0`, 2026-10-28, source received 2026-10-23 + the same patch |

Both are built for `linux/amd64`. Bump the version tag for every new push; don't overwrite a published one.

Every release is also pushed as `latest`: BGaming's PUB-rabbitstage environment watches it to update the
container (the frontend since 1.0.3, 2026-11-18; the backend from 1.0.1). Tag the same build with both,
push both, and give BGaming the version and digest for acceptance: their requirements say not to use
`latest` as the only identifier. If Harbor ever refuses to move `latest`, the project has tag
immutability on and BGaming needs to exempt `latest`.

**Versions.** Each image's version is its `package.json` `"version"`: `project/backend/package.json` here,
the root `package.json` in the frontend repo. Bump it in the release commit, and tag the image with it.
QA reads it to tie reports to a build:

- frontend (from 1.0.6): `Genecist math x.y.z · frontend x.y.z` in the browser console at load, and
  `Math v x.y.z · Frontend v x.y.z` at the end of the paytable page. The math version is the one `init`
  reports, and it's left out when `init` doesn't send it;
- backend (from 1.0.1): `Genecist backend x.y.z started on port 80...` in the container log.

The backend Dockerfile takes `--build-arg VERSION` and stops the build if it isn't the `package.json`
version. The frontend repo's Dockerfile doesn't (as of 1.0.6), so check its `package.json` by hand.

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

## Compact rounds (backend 1.1.2 + a frontend with `genecist-compact-events.ts`)

BGaming's runner refuses any backend response over 102,400 bytes ("response body too large"). BGaming
confirmed on 2026-12-23 that the limit is fixed. The runner_cli build we test with (214b0d9e) has no
such limit, which is why it never showed on the demo. In the standard event format:

- the 6 Max Win cheat presets are 168–184 KB;
- about 2.5% of Regular Bonus and 3.4% of Super Bonus buys are over the limit, a few rounds of Ante
  Bet and Mutation Spins too;
- the longest rounds measured are about 300 KB.

So from backend 1.1.2, a `play` response that would be over 80 KB carries its round in a compact form,
`resp.events_format: "genecist-compact-1"`. The compact form packs board reels, line wins and switched
symbols into short strings, and sends an all-zero `anticipation` as `0`; every other field goes as it
is. The frontend expands it back into exactly the standard round as soon as it arrives. The encoder is
`project/backend/src/compactEvents.js`.

- The Max Win presets come to 23–29 KB compact.
- Bonus and Super rounds come out 3 to 5 times smaller.
- The largest of 92,000 random rounds (2026-12-23: 40,000 each of Regular and Super Bonus, 2,000 per
  other mode and profile) came to 74.5 KB compact, and every one expanded back exactly.
- About 95% of bought bonuses, and nearly all other rounds, stay in the standard format.

**What the frontend gets**, written up for the frontend dev in
[`frontend/compact-rounds.md`](frontend/compact-rounds.md):

- [`frontend/genecist-compact-events.ts`](frontend/genecist-compact-events.ts): the decoder, a new file
  in `src/packages/bgaming/src/api/`. It belongs to us. The dev copies it unchanged; we change it only
  together with the encoder.
- One changed line in `bgaming-api-client.ts`: `rpc()` returns `expandCompactRounds(payload.result)`.
  Every response passes through there, so `play`, `init` with an open round, and `replay` are all
  covered. A response with no compact round is returned as the same object.
- `mock/replays/max-win-compact.json`: a compact Max Win round for `npm run dev:mock`
  (`?round_id=max-win-compact`), written by `node devtools/makeCompactReplayFixture.js`.
- A "Compact rounds" section in the frontend's README.

All four are in [`frontend/compact-rounds.patch`](frontend/compact-rounds.patch), made against
`genecist-fe-1.0.10` (`git apply` from the frontend repo's root). `.gitattributes` keeps the patch,
the decoder and the fixture LF on every checkout, so the patch applies on Windows too.

**How it's checked**

- `tests/contract/compactEvents.test.js` runs that `.ts` file (Node's type stripping, Node 22.18+), and
  the encoder's own mirror of it, on rounds of every mode and profile, all 168 presets, edge cases and
  every result shape. Each must expand back to exactly the standard round.
- On 2026-12-23:
  - the patch built with the frontend's own `tsc` and Vite build;
  - through runner_cli 214b0d9e, a Max Win round came back compact (30 KB) on `play`, on `init` with
    the round open, and on `replay`, and expanded to the standard round each time. The runner
    re-encodes the JSON (it re-orders keys), standard rounds included, so compare by content.

The dev tools expand compact rounds too: `api-proxy.js` (for the API tester), `mockRunner.js` and
`makePresets.js`.

**Release order:** backend 1.1.2 needs a frontend with the decoder for its compact rounds. An older
frontend would fail on them, as it fails on those rounds today. The decoder passes standard rounds
through untouched, so that frontend can go live first, or both at once; the backend can't go first.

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
