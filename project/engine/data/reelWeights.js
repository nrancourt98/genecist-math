// Design-time symbol weight tables used by generateReels.js to build fresh reel strips.
// Not the engine's runtime data (that's reels/*.json, generated from these) - this file
// is the tunable input for math balancing. SW is deliberately absent from every table: it
// never appears on a natural reel strip, it's always injected programmatically at a
// random position when a switch-spins drop occurs (see engine/features/switchSpins.js).

// --- CLUSTER STRIP DESIGN (BR0) ---
//
// Each reel column is generated independently. At each position the generator either:
//   A) Cluster mode: picks a symbol from clusterWeights, fills clusterMinLen–clusterMaxLen
//      consecutive rows with that symbol, then advances.
//   B) Random mode: picks one symbol from randomWeights, fills exactly one row, advances.
//
// clusterProbability is the per-decision probability of mode A (not the strip fraction).
// Relationship: cluster_fraction ≈ p × avgLen / (1 + p × (avgLen − 1))
//   avgLen = (clusterMinLen + clusterMaxLen) / 2 = 6.5
//   p = 0.05  →  ~25% cluster coverage
//   p = 0.09  →  ~40% cluster coverage
//   p = 0.04  →  ~20% cluster coverage
//
// CLUSTER RULES:
//   H1–H5 and L1–L5 are the only eligible cluster symbols.
//   W never clusters — switch spins are responsible for W flooding the board.
//   S never clusters — keeps S cells spread so multiple S per window stays low.
//   W and S appear only in randomWeights; they are absent from every clusterWeights table.
//
// PER-REEL STRATEGY:
//   Reel 0  — anchor reel, moderate clustering (25%), balanced H/L clusters.
//             Standard W density (no backdoor-closing needed; reel1's H-bias limits L wins
//             from W wildcard substitution).
//   Reel 1  — H-biased (40% coverage). H ≈ 60% in random, 81% in clusters.
//             Effective L density ≈ 28% vs 70% original → blocks most L-anchor runs.
//   Reel 2  — L-biased opposite (40% coverage). H ≈ 14% in random, 26% in clusters.
//             Blocks H runs that survived reel 1; keeps L wins reachable when they do
//             clear reel 1.
//   Reels 3–5 — standard weights, light clustering (20%). Provides depth for 4-6OAK wins
//               on paylines that manage to align through reels 0–2.
//
// FULLSCREEN: All 30 cells showing the same symbol is theoretically achievable when all
// 6 reels simultaneously land within a same-symbol cluster (extremely rare naturally).
// Switch spins remain the primary vehicle for near-fullscreen states in practice.

const _BR0_REEL0 = {
  // Reduced L (480 vs 585) to cut L-anchor frequency. H stays standard (~25%).
  randomWeights: { H5: 10, H4: 30, H3: 40, H2: 60, H1: 70, L5: 70, L4: 80, L3: 95, L2: 110, L1: 125, W: 28, S: 11 },
  clusterProbability: 0.04,
  clusterWeights:    { H5:  2, H4:  6, H3:  8, H2: 12, H1: 14, L5:  7, L4:  8, L3:  10, L2:  11, L1:  13 },
  clusterMinLen: 5,
  clusterMaxLen: 8,
};

const _BR0_REEL1 = {
  // H-biased, 50% cluster coverage (p=0.13 ≈ 0.5/(6.5-0.5×5.5)).
  // Blocks more L runs than 40% coverage; also reduces W-sub-L backdoor (W on reel0 +
  // reel1=H-cluster → H-anchor win, not L).
  randomWeights: { H5: 15, H4: 45, H3: 60, H2: 90, H1: 105, L5: 35, L4: 40, L3: 50, L2: 60, L1: 70, W: 28, S: 11 },
  clusterProbability: 0.19,  // 60% H-cluster coverage: p = 0.6/(6.5-0.6×5.5) = 0.6/3.2 = 0.1875
  clusterWeights:    { H5:  5, H4: 15, H3: 20, H2:  30, H1:  35, L5:  3, L4:  4, L3:   5, L2:   6, L1:   7 },
  clusterMinLen: 5,
  clusterMaxLen: 8,
};

const _BR0_REEL2 = {
  // Strongly L-dominant (50% L-cluster coverage, H only 7% effective).
  // Blocks H runs from reels 0+1: when reel2 lands in L-cluster, H line stops at reel2.
  // clusterProbability 0.13 ≈ 50% coverage: p = 0.5/(6.5 - 0.5×5.5) = 0.5/3.75 = 0.133
  randomWeights: { H5:  2, H4:  6, H3:  8, H2:  12, H1:  14, L5: 85, L4: 95, L3: 115, L2: 135, L1: 155, W: 28, S: 11 },
  clusterProbability: 0.13,
  clusterWeights:    { H5:  0, H4:  1, H3:  1, H2:   2, H1:   2, L5: 10, L4: 11, L3:  13, L2:  15, L1:  17 },
  clusterMinLen: 5,
  clusterMaxLen: 8,
};

const _BR0_REEL_STD = {
  // Reels 3-5: standard weights, 20% clustering. Standard L depth allows 4-6OAK wins on
  // paylines that successfully align through the blocking reels 1 and 2.
  randomWeights: { H5: 10, H4: 30, H3: 40, H2:  60, H1:  70, L5: 85, L4: 95, L3: 115, L2: 135, L1: 155, W: 28, S: 11 },
  clusterProbability: 0.04,
  clusterWeights:    { H5:  2, H4:  6, H3:  8, H2:  12, H1:  14, L5:  9, L4: 10, L3:  12, L2:  14, L1:  16 },
  clusterMinLen: 5,
  clusterMaxLen: 8,
};

const BR0_WEIGHTS = [
  _BR0_REEL0,
  _BR0_REEL1,
  _BR0_REEL2,
  _BR0_REEL_STD,
  _BR0_REEL_STD,
  _BR0_REEL_STD,
];

// Free-spin strips are flat random (no clustering) — switch spins handle symbol flooding.
// Non-S weights are x10 of the original table so S can be tuned at one-tenth granularity.
const FR0_WEIGHTS = {
  // H reduced ~50% vs original: fewer switch-target cells = lower per-trigger win.
  // W cut from 31→10: natural wilds drive a disproportionate share of FS RTP.
  H5: 4, H4: 4, H3: 9, H2: 13, H1: 17,
  L5: 90, L4: 100, L3: 110, L2: 120, L1: 130,
  W: 10,
  S: 18,
};

const FR1_WEIGHTS = {
  H5: 4, H4: 5, H3: 6, H2: 7, H1: 8,
  L5: 9, L4: 10, L3: 11, L2: 12, L1: 13,
  W: 6,
  S: 2,
};

// Buy-mode strips — decoupled from FR0/FR1 so bonus/super buy RTP can be calibrated
// independently of naturally-triggered FS sessions.

// FR0_BUY: bonus buy (R-mode FS). H and W boosted vs FR0 to push bonus buy toward
// 96% RTP at 100x cost. Natural FS (FR0) is untouched.
// H: 47->79 (+68%), W: 10->28 (+180%) to increase switch win and natural W lines.
const FR0_BUY_WEIGHTS = {
  H5: 7, H4: 8, H3: 15, H2: 22, H1: 27,
  L5: 90, L4: 100, L3: 110, L2: 120, L1: 130,
  W: 28,
  S: 18,
};

// FR1_BUY: super buy (S-mode FS). H reduced 30->20 while L increases by 10 to keep
// total pool = 93 (same as FR1). S and W absolute counts unchanged so retrigger rate
// and natural W wins stay the same; only H density drops (32%->21.5%).
// Target: ~96% RTP at 300x cost.
const FR1_BUY_WEIGHTS = {
  H5: 3, H4: 4, H3: 4, H2: 4, H1: 5,
  L5: 12, L4: 13, L3: 14, L2: 13, L1: 13,
  W: 6,
  S: 2,
};

// --- WILD BOOST (free-spin strips) ---
//
// Wilds lost their free-spin multipliers in 2026-12 (see docs/architecture.md, "wild
// multipliers removed"). To win back that value, each free-spin strip gets `count` of its
// low-pay cells turned into W, on top of the strip generated from the weights above. It's the
// same mechanism as the 94% strips below (deriveStrip): a fixed seeded order over the eligible
// cells, so count N+1 is count N plus one more wild, and tuning stays monotone. Regenerating a
// strip from new weights instead reshuffles every cell, and the S-mode strips are so sensitive to
// their exact layout that two shuffles of the same weights differ by 20pp of super RTP. S cells
// never change, so every trigger, retrigger and upgrade rate is the same as before.
//
// Counts were set by paired simulation (2026-12), together with the free-spin switch rates in
// config/switchTables.js: FR0 and FR1 bring the natural R and S session values back to the
// certified 80.6x and 377.5x (so base, baseplus and feature_spins land where they were), FR0_BUY
// and FR1_BUY put bonus and super at 96.1% (FR0_BUY and FR1_BUY re-centred on 2026-12-12 against
// a scaled certification precheck, sim/certify.js --scale 0.05, then again on 2026-12-15 against
// the full certification run of 015903b: FR0_BUY 319 -> 320, FR1_BUY 404 -> 406). Per extra wild, roughly: FR0 +0.026x per R session
// (~0.011pp of base), FR1 +0.28x per S session (~0.011pp of base), FR0_BUY +0.07pp of bonus,
// FR1_BUY +0.07pp of super (+0.03pp of bonus through R->S upgrades). Single wilds are lumpy
// (FR1_BUY 404 -> 405 moved super 0.004pp, 405 -> 406 0.08pp): measure, don't interpolate.
const LOW_TO_WILD = { L1: "W", L2: "W", L3: "W", L4: "W", L5: "W" };

const WILD_BOOST = {
  FR0:     { seed: 20261201, map: LOW_TO_WILD, count: 263 },
  FR1:     { seed: 20261202, map: LOW_TO_WILD, count: 445 },
  FR0_BUY: { seed: 20261203, map: LOW_TO_WILD, count: 320 },
  FR1_BUY: { seed: 20261204, map: LOW_TO_WILD, count: 406 },
};

// --- 94% RTP PROFILE STRIPS ---
//
// Each 94% strip is its 96% source strip with `count` cells swapped through `map` (a high-pay
// symbol to its low-pay counterpart). Swap positions follow a fixed seeded order over the
// eligible cells, so raising `count` only adds swaps on top of the previous ones - tuning
// stays monotone, and paired simulation can measure each step. S is never eligible, so the
// scatter layout - and with it every feature trigger, retrigger and upgrade rate - is
// identical to the 96% profile. `maxRun` (BR0 only) limits swaps to cells in same-symbol
// runs no longer than that, so BR0's clusters (5-8 long) stay visually intact.
//
// Counts were set by paired simulation against the 96% math, aiming every mode at 94.00%. BR0_94
// dates from 2026-10; the free-spin counts were re-set in 2026-12, after the wild multipliers were
// removed (the free-spin sources now carry their wild boost, which the swaps leave alone), and
// re-centred on 2026-12-12 against a scaled certification precheck (both profiles' levels from that
// run, plus paired differences for each count change). The two buy counts were re-centred again on
// 2026-12-15 against the full certification run of 015903b (FR0_BUY_94 72 -> 70, FR1_BUY_94 60 -> 67):
//   BR0_94      53 swaps  base-game wins -1.03pp of base (also feature_spins -2.6pp, offset by its 94% bag)
//   FR1_94      54 swaps  natural Super FS session value -2.5%, R sessions -2.1% via upgrades; with
//                         BR0_94 this one count puts both base and baseplus at 94.00%
//   FR0_BUY_94  70 swaps  bonus ~-1.2pp (plus ~-0.9pp from FR1_BUY_94 through R->S upgrades)
//   FR1_BUY_94  67 swaps  super -2.10pp (~0.03pp per swap, lumpy: 66 -> 67 moved it 0.006pp)
// There is no FR0_94: R sessions lose their share through their R->S upgrades onto FR1_94, and
// FR1_94's count alone lands base and baseplus together.
const HIGH_TO_LOW = { H1: "L1", H2: "L2", H3: "L3", H4: "L4", H5: "L5" };

const DERIVED_REELS = {
  BR0_94:     { source: "BR0",     seed: 20261101, map: HIGH_TO_LOW, count: 53, maxRun: 2 },
  FR1_94:     { source: "FR1",     seed: 20261103, map: HIGH_TO_LOW, count: 54 },
  FR0_BUY_94: { source: "FR0_BUY", seed: 20261104, map: HIGH_TO_LOW, count: 70 },
  FR1_BUY_94: { source: "FR1_BUY", seed: 20261105, map: HIGH_TO_LOW, count: 67 },
};

module.exports = { BR0_WEIGHTS, FR0_WEIGHTS, FR1_WEIGHTS, FR0_BUY_WEIGHTS, FR1_BUY_WEIGHTS, WILD_BOOST, DERIVED_REELS };
