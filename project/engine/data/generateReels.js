// Builds fresh reel-strip CSVs from the weight tables in reelWeights.js, then converts
// them to JSON via convertReels.js's existing convertOne(). Run via `npm run gen-reels`.
//
// BR0 uses per-reel cluster configs (see reelWeights.js header). Each reel column is
// generated independently via generateClusteredColumn(), then assembled into row-major
// form. FR0 and FR1 use flat random strips (no clustering).

const fs = require("node:fs");
const path = require("node:path");
const { createLocalPrng } = require("../rng/localPrng");
const { convertOne } = require("./convertReels");
const { BR0_WEIGHTS, FR0_WEIGHTS, FR1_WEIGHTS, FR0_BUY_WEIGHTS, FR1_BUY_WEIGHTS, WILD_BOOST, DERIVED_REELS } = require("./reelWeights");

const REELS_DIR = path.join(__dirname, "reels");
const NUM_REELS = 6;
const STRIP_ROWS = 1000;

function buildWeightedPool(weights) {
  const pool = [];
  for (const [symbol, weight] of Object.entries(weights)) {
    for (let i = 0; i < weight; i++) pool.push(symbol);
  }
  return pool;
}

// Minimum S cells guaranteed per reel column. With this seed (20260619) the column-by-
// column RNG consumption pattern lands some reels well below the expected count. Injecting
// S at random positions brings each column up to the floor without changing cluster runs in
// aggregate (S breaks individual cluster slots occasionally, which is fine — S is a scatter
// and players expect it to appear anywhere). Target count keeps total E[S visible per board]
// near the original ~0.43 (6 reels × 5 rows × 12/1000 = 0.36; natural counts typically add
// another 2–6 on luckier reels, pushing the average closer to original).
const TARGET_S_PER_REEL = 10;

/**
 * Generates one reel's 1000-row column using alternating cluster / random sections.
 * Cluster symbols (H1-H5, L1-L5) fill clusterMinLen–clusterMaxLen consecutive rows.
 * W and S appear only as single random cells (not in clusterWeights).
 * Scatter count is guaranteed to be at least TARGET_S_PER_REEL via post-injection.
 */
function generateClusteredColumn(config, rng) {
  const { randomWeights, clusterProbability, clusterWeights, clusterMinLen, clusterMaxLen } = config;
  const randomPool  = buildWeightedPool(randomWeights);
  const clusterPool = buildWeightedPool(clusterWeights);
  const col = [];

  // clusterProbability is a per-decision probability. At each position we decide:
  //   - with probability p: start a cluster of length [min, max] and advance by that length
  //   - with probability 1-p: place one random cell and advance by 1
  // The integer threshold scales p to match rng.randInt(1000)'s [0, 999] output.
  const threshold = Math.round(clusterProbability * 1000);

  while (col.length < STRIP_ROWS) {
    const remaining = STRIP_ROWS - col.length;
    if (rng.randInt(1000) < threshold) {
      const sym = clusterPool[rng.randInt(clusterPool.length)];
      const len = clusterMinLen + rng.randInt(clusterMaxLen - clusterMinLen + 1);
      for (let i = 0; i < Math.min(len, remaining); i++) col.push(sym);
    } else {
      col.push(randomPool[rng.randInt(randomPool.length)]);
    }
  }

  // Guarantee minimum scatter count. Injecting S into cluster runs is acceptable — the
  // visual cluster is mostly preserved and S is expected to appear anywhere on the board.
  let sCount = col.filter((s) => s === "S").length;
  while (sCount < TARGET_S_PER_REEL) {
    const pos = rng.randInt(STRIP_ROWS);
    if (col[pos] !== "S") {
      col[pos] = "S";
      sCount++;
    }
  }

  return col; // length === STRIP_ROWS
}

/**
 * Generates a full strip from an array of NUM_REELS cluster configs.
 * Returns STRIP_ROWS rows × NUM_REELS columns (row-major, matching the existing JSON format).
 */
function generateClusteredStrip(reelConfigs, rng) {
  const cols = reelConfigs.map((cfg) => generateClusteredColumn(cfg, rng));
  return Array.from({ length: STRIP_ROWS }, (_, row) => cols.map((col) => col[row]));
}

/**
 * Generates a flat-random strip (all reels share one pool, or each reel has its own pool).
 * @param {object|object[]} weights - single {symbol:weight} or array of NUM_REELS objects
 * @returns {string[][]} STRIP_ROWS rows × NUM_REELS columns
 */
function generateStrip(weights, rng) {
  const pools = Array.isArray(weights)
    ? weights.map(buildWeightedPool)
    : Array.from({ length: NUM_REELS }, () => buildWeightedPool(weights));
  return Array.from({ length: STRIP_ROWS }, () =>
    pools.map((pool) => pool[rng.randInt(pool.length)])
  );
}

function writeStripCsv(name, rows) {
  const csvPath = path.join(REELS_DIR, `${name}.csv`);
  fs.writeFileSync(csvPath, rows.map((row) => row.join(",")).join("\n"));
}

/** Length of the same-symbol vertical run through (row, reel), wrapping like drawBoard does. */
function runLength(rows, row, reel) {
  const len = rows.length;
  const symbol = rows[row][reel];
  let run = 1;
  while (run < len && rows[(row + run) % len][reel] === symbol) run++;
  for (let back = 1; run < len && rows[(row - back + len) % len][reel] === symbol; back++) run++;
  return run;
}

/**
 * Derives a strip from `rows` by swapping `count` cells through `map` (see reelWeights.js
 * DERIVED_REELS). Eligible cells are those whose symbol is a key of `map` and whose run is at
 * most `maxRun`, both judged on the source strip; they're shuffled once with `seed` and the
 * first `count` are swapped, so count N+1 is always count N plus one more swap.
 * @returns {string[][]} a new strip; `rows` is not modified
 */
function deriveStrip(rows, { seed, map, count, maxRun = Infinity }) {
  const eligible = [];
  for (let reel = 0; reel < rows[0].length; reel++) {
    for (let row = 0; row < rows.length; row++) {
      if (map[rows[row][reel]] && runLength(rows, row, reel) <= maxRun) eligible.push([row, reel]);
    }
  }
  if (count > eligible.length) throw new Error(`deriveStrip: count ${count} > ${eligible.length} eligible cells`);

  const rng = createLocalPrng(seed);
  for (let i = eligible.length - 1; i > 0; i--) {
    const j = rng.randInt(i + 1);
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }

  const out = rows.map((r) => r.slice());
  for (const [row, reel] of eligible.slice(0, count)) out[row][reel] = map[out[row][reel]];
  return out;
}

// Each strip gets its own independent RNG seed, so FR0/FR1 are stable regardless of how many
// RNG calls BR0 cluster generation consumes (which varies with cluster decisions), and the
// buy strips can be regenerated independently.
const STRIP_SEEDS = { BR0: 20260619, FR0: 20261001, FR1: 20261002, FR0_BUY: 20261003, FR1_BUY: 20261004 };
const STRIP_WEIGHTS = { BR0: BR0_WEIGHTS, FR0: FR0_WEIGHTS, FR1: FR1_WEIGHTS, FR0_BUY: FR0_BUY_WEIGHTS, FR1_BUY: FR1_BUY_WEIGHTS };

/**
 * Builds a generated (non-derived) strip from a weight table with its own seed, then applies
 * its wild boost (reelWeights.js WILD_BOOST) - what `npm run gen-reels` writes, and what
 * sim/paired.js uses to try alternatives.
 * @param {string} name - a key of STRIP_SEEDS
 * @param {object|object[]} [weights] - defaults to the strip's table in reelWeights.js
 * @param {number} [wildCount] - defaults to the strip's WILD_BOOST count
 * @returns {string[][]}
 */
function buildStrip(name, weights = STRIP_WEIGHTS[name], wildCount = WILD_BOOST[name]?.count ?? 0) {
  if (!(name in STRIP_SEEDS)) throw new Error(`Not a generated strip: ${name}`);
  const rng = createLocalPrng(STRIP_SEEDS[name]);
  const isCluster = Array.isArray(weights) && weights[0]?.clusterProbability !== undefined;
  const rows = isCluster ? generateClusteredStrip(weights, rng) : generateStrip(weights, rng);
  if (wildCount === 0) return rows;
  if (!WILD_BOOST[name]) throw new Error(`${name} has no wild boost`);
  return deriveStrip(rows, { ...WILD_BOOST[name], count: wildCount });
}

if (require.main === module) {
  const strips = {};
  for (const name of Object.keys(STRIP_SEEDS)) {
    strips[name] = buildStrip(name);
    writeStripCsv(name, strips[name]);
    convertOne(name);
  }

  // 94% profile strips, derived from the 96% strips above.
  for (const [name, spec] of Object.entries(DERIVED_REELS)) {
    writeStripCsv(name, deriveStrip(strips[spec.source], spec));
    convertOne(name);
  }
}

module.exports = { STRIP_SEEDS, generateStrip, generateClusteredStrip, buildStrip, deriveStrip };
