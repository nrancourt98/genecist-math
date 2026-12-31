# Frontend change: compact rounds

For the Genecist frontend. One new file and one changed line, plus a mock round to test with.
Nothing else in the game changes.

## Why

BGaming's runner refuses any backend response over 102,400 bytes, and BGaming has confirmed the limit
is fixed. A long free-spin round goes over it: a Max Win round is about 185 KB, the longest bonus
rounds about 300 KB. The runner then answers the spin with an error, so those rounds can't be played.
The 6 Max Win cheat presets always hit it, and so do about 3% of bought bonuses.

From backend 1.1.2, a `play` response that would be over 80 KB carries its round in a compact form
instead, marked with `events_format: "genecist-compact-1"` on its `resp`. The compact form holds
exactly the same round in a third to a fifth of the size: the Max Win rounds come to 23 to 29 KB.
About 97% of rounds are small enough to come in the standard format as before.

## What changes in the frontend

| File | Change |
|---|---|
| `src/packages/bgaming/src/api/genecist-compact-events.ts` | **New.** Turns a compact round back into the standard format. |
| `src/packages/bgaming/src/api/bgaming-api-client.ts` | `rpc()` now ends `return expandCompactRounds(payload.result);` instead of `return payload.result;`, plus its import. |
| `mock/replays/max-win-compact.json` | **New.** A Max Win round exactly as the backend sends it, for `npm run dev:mock`. |
| `README.md` | A "Compact rounds" section saying the above. |

All of it is in [`compact-rounds.patch`](compact-rounds.patch), made against the `genecist-fe-1.0.10`
delivery. From the frontend repo's root:

```
git apply compact-rounds.patch
```

`rpc()` is the one place every response passes through, so this covers each way a round reaches the
game: `play` (`resp`), `init` with a round still open (`state.resp`), and `replay` (`steps[].resp`).
Everything after `rpc()` (the parsers, the flow, the replay code) keeps receiving the standard format
it reads today. A response with no compact round in it is returned as the very same object, so
standard rounds go through exactly as before.

## The compact format

The header of `genecist-compact-events.ts` describes it in full. Only three fields are packed, and
everything else is sent as it is:

| Standard | Compact |
|---|---|
| a reel: `[{"name":"L5"},{"name":"S","scatter":true},…]` | `"L5,S,…"` (`W`, `S` and `SW` stand for those cells with their flag) |
| a line win: `{"symbol":"H5","kind":6,"win":2000,"positions":[…6 cells…],"meta":{…}}` | `"H5,2000,1,000000"`: symbol, win, line, then the row on each reel |
| a switched symbol: `{"reel":3,"row":3,"symbol":"H5"}` | `"3,3,H5"` |
| an all-zero `anticipation`: `[0,0,0,0,0,0]` | `0` |

The backend packs a value only when expanding it gives back exactly the original; anything else is
sent in its standard form. Its tests run this same `.ts` file on 1,200 rounds across every mode and
RTP profile, all 168 cheat presets at both profiles, and hand-made edge cases; each one has to
expand back to exactly the standard round. A larger run of 92,000 random rounds expanded back exactly
too, and its largest compact round was 74.5 KB.

## Please don't edit `genecist-compact-events.ts`

The file belongs to the backend: it changes only when the backend's encoder changes, and its master
copy is `publish/frontend/genecist-compact-events.ts` in genecist-math, where the tests run. If it
needs to change, we send a new copy. Replace the old one with it as it is.

## Testing it

- **On the dev server:** `npm run dev:mock`, then open `http://localhost:5173/?round_id=max-win-compact`.
  That's the "Free Spins - Max Win during Switch Spins" preset: a 10,000x round, free spins then Switch
  Spins, sent compact (29 KB; it would be 188 KB standard). It should play exactly like any other replay.
- **On BGaming's environment,** once this frontend and backend 1.1.2 are both up: play the six Max Win
  presets. Before this change they end in "response body too large". With it, they play to the end.
- In the browser's network tab, a compact round's `resp` shows `"events_format": "genecist-compact-1"`.
  What the game logs and plays is always the standard format.

## Releases

- This frontend works with every backend. It passes standard rounds through untouched, so it can go
  live before backend 1.1.2 does.
- Backend 1.1.2 needs this frontend for rounds over 80 KB. They fail today anyway, but an older
  frontend would show an error on them instead of playing them. So both go to BGaming together, or
  this frontend first.
- It's a new frontend version: bump `package.json` (1.0.11 after 1.0.10).

## The 1.0.10 on BGaming's Harbor

To get the game working on BGaming without waiting for a new delivery, we built 1.0.10 ourselves on
2026-12-24: the `genecist-fe-1.0.10` delivery plus two patches. It went out together with backend 1.1.2.

1. [`compact-rounds.patch`](compact-rounds.patch), as above.
2. [`1.0.10-i18n-apply-overrides.patch`](1.0.10-i18n-apply-overrides.patch). The delivery didn't
   build. `MainGame.initServices()` calls `i18n.applyOverrides('social')`, but `I18n` has no such
   method, so `tsc` stops `npm run release` (TS2339). The patch adds it to
   `src/packages/core/src/services/i18n.ts`. It lays the `social` block of the active locale's texts
   over the texts, merging nested keys one by one: `social.panel.total_bet` replaces
   `panel.total_bet` and keeps the rest of `panel`.
   - In a social session in English, 27 texts change to the social wording, and none is lost.
   - A locale without a `social` block (all of them except English) keeps its own texts, rather
     than taking the English ones.

So in your next delivery:

- Apply both patches, or keep your own `applyOverrides` if you have one: ours is only a stand-in
  for what your code calls.
- Please check that the social wording is what you meant.
- Bump `package.json` to 1.0.11; 1.0.10 is taken.

## The 1.0.11 on BGaming's Harbor

1.0.11 (BlondeRabbit/genecist `master` af39801) removed `applyOverrides`, so the i18n patch above is
no longer needed. We built 1.0.11 on 2026-12-27 with only `compact-rounds.patch`, which applied
cleanly. It's committed on our local branch `genecist-compact` (cacd4e5), on top of your master.

## The 1.0.12 on BGaming's Harbor

We built 1.0.12 on 2026-12-28 from your master 1028e57 (`v.1.0.12` plus the "Update Locales"
merge). `compact-rounds.patch` applied cleanly again, and none of the four files it touches changed
in 1.0.12. It's on our local branch `genecist-compact` as a0fec4a; the 1.0.11 commit is kept as the
local tag `harbor-frontend-1.0.11`.

## The 1.0.13 on BGaming's Harbor

We built 1.0.13 on 2026-12-30 from your master b62596a (`v1.0.13` plus "update locales"). The patch
applied cleanly again: 1.0.13 changes the round parsers, but none of the four files the patch
touches. It's on `genecist-compact` as 0ea81ac; 1.0.12's commit is kept as the local tag
`harbor-frontend-1.0.12`.

Your new max win notice works with compact rounds as well: it reads the round's `wincap` event, and
the compact format packs only boards, anticipation, line wins and switched symbols, so that event
comes through exactly as it is. Our compact test round (`mock/replays/max-win-compact.json`) and your
`mock/replays/max-win.json` carry the same event, `{"type":"wincap","amount":1000000}`.

Until the decoder is on your master, we apply the patch again on each new version. Merging it would
save that step: the commit touches only the four files listed above.
