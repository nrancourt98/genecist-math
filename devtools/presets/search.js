// Search machinery for god-mode cheat presets (see devtools/makePresets.js).
//
// A preset is the list of raw u32s the engine draws during one round, in order. We build a
// round one step at a time (one engine.resolveOneSpin call = one board): for each step we
// try candidate draws until one does what the scenario wants under BOTH RTP profiles,
// keep its draws, and move on. Every draw is stored as the middle of its bucket
// (floor((i + 0.5) * 2^32 / n) for randInt(n) = i), so no value sits on a boundary.
//
// Candidates come from a seeded PRNG, but a scenario can steer some draws:
// - stops: the first 6 draws of every step are the reel stops (drawBoard runs first in
//   every phase), so a scenario can pick stops whose 5-row window shows given symbols.
// - byN: force the next draw(s) of a given size n, e.g. n = 4000 is the base game's "extra
//   switch spins" check. switchDraws() gives the sizes of the switch draws for a given state.
// Any values are valid god data, so steering only changes what we find, not what's allowed.

const engine = require("../../project/engine");
const { getReel } = require("../../project/engine/config/reels");
const { getRtpProfile, profileReelName } = require("../../project/engine/config/rtpProfiles");
const { PAYLINES } = require("../../project/engine/config/paylines");

const PROFILES = ["96", "94"]; // index 0 drives the search; every candidate must also work on the rest
const TWO_32 = 0x100000000;
const REELS = 6;
const ROWS = 5;
const BET = 100; // cents; with a 100-cent bet, cents == the engine's centi-multiplier

// ---------------------------------------------------------------------------------------
// PRNGs

function mulberry32(seed) {
  let state = seed >>> 0;
  return function nextUint32() {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

// The search's own choices (which line, which reels, which stop) and the candidate seeds.
let choose = mulberry32(1);
let seedCounter = 1;

function initSearch(seed) {
  choose = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  seedCounter = Math.imul(seed, 7919) >>> 0;
}

function rand(n) {
  return Math.floor((choose() / TWO_32) * n);
}

function pick(arr) {
  return arr[rand(arr.length)];
}

function pickReels(count, from = [0, 1, 2, 3, 4, 5]) {
  const pool = from.slice();
  const out = [];
  while (out.length < count) out.push(pool.splice(rand(pool.length), 1)[0]);
  return out.sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------
// Recording and replaying draws

// Same derivation as engine/rng/deriveRng.js, plus forcing and recording.
function recordingRng(seed, force) {
  const next = mulberry32(seed);
  const values = [];
  const byN = (force && force.byN ? force.byN : []).map((r) => ({ ...r, left: r.times ?? 1 }));
  const stops = force && force.stops;

  function randInt(n) {
    const d = values.length;
    let i;
    if (stops && d < REELS && stops[d] !== undefined) {
      if (n !== 1000) throw new Error(`draw ${d} was expected to be a reel stop, got randInt(${n})`);
      i = stops[d];
    } else {
      const rule = byN.find((r) => r.n === n && r.left > 0);
      if (rule) {
        rule.left -= 1;
        i = rule.i;
      } else {
        i = Math.floor((next() / TWO_32) * n);
      }
    }
    values.push(Math.floor(((i + 0.5) * TWO_32) / n));
    return i;
  }

  const rng = {
    randInt,
    randRange: (min, max) => min + randInt(max - min + 1),
    randBool: () => randInt(2) === 0,
    pickFromBag: (bag) => bag[randInt(bag.length)],
    sampleWithoutReplacement: (pool, count) => {
      const remaining = pool.slice();
      const picked = [];
      for (let k = 0; k < count; k++) picked.push(remaining.splice(randInt(remaining.length), 1)[0]);
      return picked;
    },
    shuffle: (arr) => {
      const copy = arr.slice();
      for (let k = copy.length - 1; k > 0; k--) {
        const j = randInt(k + 1);
        [copy[k], copy[j]] = [copy[j], copy[k]];
      }
      return copy;
    },
  };
  return { rng, values };
}

// As backend/src/godMode.js reads god data: in order, then holding the last value.
function replayRng(values) {
  let cursor = 0;
  const rng = engine.createRngFromUint32Source(() => values[Math.min(cursor++, values.length - 1)] >>> 0);
  return { rng, used: () => cursor };
}

// One candidate step: record on the first profile, replay the same numbers on the others.
// Returns null if `accept` rejects any profile's result, or if the profiles don't use the
// same number of draws (the rest of the round would be misaligned).
function tryStep(states, seed, force, accept) {
  const rec = recordingRng(seed, force);
  const results = [engine.resolveOneSpin(states[0], rec.rng)];
  const infos = [stepInfo(states[0], results[0])];
  if (!accept(infos[0])) return null;
  for (let k = 1; k < states.length; k++) {
    const rep = replayRng(rec.values);
    results.push(engine.resolveOneSpin(states[k], rep.rng));
    if (rep.used() !== rec.values.length) return null;
    infos.push(stepInfo(states[k], results[k]));
    if (!accept(infos[k])) return null;
  }
  return { values: rec.values, results, infos };
}

// ---------------------------------------------------------------------------------------
// What happened in one step

function stepInfo(before, res) {
  const ev = res.events;
  const after = res.roundState;
  const reveal = ev.find((e) => e.type === "reveal");
  const updates = ev.filter((e) => e.type === "updateBoard");
  const board = updates.length ? updates[updates.length - 1].board : reveal.board; // board the wins were paid on
  const winInfo = ev.find((e) => e.type === "winInfo");
  const wins = winInfo ? winInfo.wins : [];
  const sw = ev.find((e) => e.type === "newSwitch");
  const swSpins = ev.find((e) => e.type === "newSwitchSpins");
  const switching = ev.find((e) => e.type === "switchingSymbols");
  const trig = ev.find((e) => e.type === "freeSpinTrigger");
  const inFs = before.phase === "freespins";
  const counted = inFs && before.switch.spins === 0;
  const revealScatters = (reels) => reels.flat().filter((c) => c.scatter).length;
  const wildCells = board.flat().filter((c) => c.name === "W");

  const lineWilds = (w) => w.positions.map((p) => board[p.reel][p.row]).filter((c) => c.name === "W");

  return {
    phase: before.phase,
    gameMode: inFs ? before.freeSpin.mode : "base",
    win: res.winDeltaCenti,
    total: after.basegameWinsCenti + after.freegameWinsCenti,
    baseTotal: after.basegameWinsCenti,
    wins,
    lines: wins.length,
    scatters: revealScatters(reveal.board),
    // The frontend slows a reel down once 2 scatters have landed on the reels before it.
    anticipation: revealScatters(reveal.board.slice(0, REELS - 1)) >= 2,
    wildCount: wildCells.length,
    switchDrop: Boolean(sw),
    switchWild: sw ? sw.info.wild : null,
    switchTotal: swSpins ? swSpins.spins : null,
    switching: Boolean(switching),
    switchingTo: switching ? switching.switchedSymbols[0].symbol : null,
    switchSpinsBefore: before.switch.spins,
    trigger: !inFs && Boolean(trig),
    triggerScatters: !inFs && trig ? trig.positions.length : 0,
    triggerMode: !inFs && trig && after.freeSpin ? after.freeSpin.mode : null,
    upgrade: inFs && Boolean(trig),
    retrigger: ev.some((e) => e.type === "freeSpinRetrigger"),
    wincap: ev.some((e) => e.type === "wincap"),
    final: res.isRoundFinal,
    counted,
    fsIndex: counted ? before.freeSpin.fs + 1 : null,
    fsDone: inFs ? before.freeSpin.fs : null,
    isLastFs: counted && before.freeSpin.fs === before.freeSpin.totFs - 1,
    // A paying line made of `symbol` only (no wild helping), `kind` long.
    pureWin: (symbol, kind) =>
      wins.some((w) => w.symbol === symbol && w.kind === kind && w.positions.every((p) => board[p.reel][p.row].name === symbol)),
    // A paying line of another symbol that a wild helps complete.
    wildHelps: () => wins.some((w) => w.symbol !== "W" && lineWilds(w).length > 0),
  };
}

function summarize(infos) {
  const last = infos[infos.length - 1];
  const fsInfos = infos.filter((i) => i.phase === "freespins");
  const modes = [];
  for (const i of fsInfos) if (modes[modes.length - 1] !== i.gameMode) modes.push(i.gameMode);
  const trig = infos.find((i) => i.trigger);
  return {
    infos,
    total: last.total,
    fs: Boolean(trig),
    triggerScatters: trig ? trig.triggerScatters : 0,
    baseTotal: trig ? trig.baseTotal : last.baseTotal,
    modes,
    fsSpins: fsInfos.filter((i) => i.counted).length,
    retriggers: infos.filter((i) => i.retrigger).length,
    upgrades: infos.filter((i) => i.upgrade).length,
    wincap: infos.some((i) => i.wincap),
    switchInBase: infos.some((i) => i.phase === "base" && i.switchDrop),
    switchInFs: fsInfos.some((i) => i.switchDrop),
    met: (pred) => infos.some(pred),
    steps: infos.length,
  };
}

// ---------------------------------------------------------------------------------------
// Steering reel stops

// Logical strip for the step about to run (base/ante/buy-trigger boards use BR0).
function stripNames(state) {
  const logical = state.phase === "freespins" ? state.freeSpin.reelSet : "BR0";
  return PROFILES.map((p) => profileReelName(getRtpProfile(p), logical));
}

function windowOf(strip, stop, reel) {
  const out = [];
  for (let r = 0; r < ROWS; r++) out.push(strip[(stop + r) % strip.length][reel]);
  return out;
}

const stopCache = new Map();

// Stops whose window passes every constraint on every profile's strip.
function stopsFor(names, reel, constraints) {
  const key = `${names.join("+")}|${reel}|${constraints.map((c) => c.key).join("&")}`;
  if (!stopCache.has(key)) {
    const strips = names.map(getReel);
    const ok = [];
    for (let stop = 0; stop < strips[0].length; stop++) {
      if (strips.every((s) => constraints.every((c) => c.test(windowOf(s, stop, reel))))) ok.push(stop);
    }
    stopCache.set(key, ok);
  }
  return stopCache.get(key);
}

// Constraints on one reel's 5-row window.
const C = {
  at: (symbol, row) => ({ key: `${symbol}@${row}`, test: (w) => w[row] === symbol }),
  notAt: (symbols, row) => ({ key: `!${symbols.join("|")}@${row}`, test: (w) => !symbols.includes(w[row]) }),
  count: (symbols, min, max = ROWS) => ({
    key: `#${symbols.join("|")}${min}-${max}`,
    test: (w) => {
      const n = w.filter((s) => symbols.includes(s)).length;
      return n >= min && n <= max;
    },
  }),
};

const none = () => Array.from({ length: REELS }, () => []);

function merge(...perReelLists) {
  const out = none();
  for (const per of perReelLists) per.forEach((list, reel) => out[reel].push(...list));
  return out;
}

// `symbol` on the first `kind` reels of a payline (wild on reel `wildAt` if given), and the
// run broken right after.
function lineOf(symbol, kind, lineIndex = rand(PAYLINES.length), wildAt = null) {
  const path = PAYLINES[lineIndex];
  const per = none();
  for (let reel = 0; reel < kind; reel++) per[reel].push(C.at(reel === wildAt ? "W" : symbol, path[reel]));
  if (kind < REELS) per[kind].push(C.notAt([symbol, "W"], path[kind]));
  return per;
}

// Exactly one scatter on each listed reel, none elsewhere.
function scattersOn(reels) {
  return none().map((list, reel) => [C.count(["S"], reels.includes(reel) ? 1 : 0, reels.includes(reel) ? 1 : 0)]);
}

// At least `min` of `symbols` in each listed reel's window.
function rich(symbols, min, reels = [0, 1, 2, 3, 4, 5]) {
  return none().map((list, reel) => (reels.includes(reel) ? [C.count(symbols, min)] : []));
}

// A force function for a step spec: per try, builds constraints and picks a stop per reel.
// Returns null (skip this try) if some reel has no stop that fits. byN is a list of rules, or
// a function of ctx returning one.
function steer(buildConstraints, byN) {
  return (ctx) => {
    const rules = typeof byN === "function" ? byN(ctx) : byN;
    let stops;
    if (buildConstraints) {
      const per = buildConstraints(ctx);
      const names = stripNames(ctx.state);
      stops = [];
      for (let reel = 0; reel < REELS; reel++) {
        if (per[reel].length === 0) { stops.push(undefined); continue; }
        const ok = stopsFor(names, reel, per[reel]);
        if (ok.length === 0) return null;
        stops.push(pick(ok));
      }
    }
    return { stops, byN: rules };
  };
}

// Sizes of the switch draws the step about to run from `state` makes, in order: the drop
// check (dropN; index 0 = a drop), then if it drops, its reel and row, the spins award (spinsN,
// ascending, so the last index is the most spins) and the number of new symbols (countN,
// likewise). Both profiles share these tables (the 94% profile only overrides the
// feature_spins bag, same size), so forcing by size works the same on both.
function switchDraws(state) {
  const tables = getRtpProfile(PROFILES[0]).switchTables;
  const mode = state.phase === "freespins" ? state.freeSpin.mode : "base";
  const isBuy = state.betMode === "bonus" || state.betMode === "super";
  const initial = (isBuy ? tables.INITIAL_DROP_CHANCE_ONE_IN_BUY : tables.INITIAL_DROP_CHANCE_ONE_IN)[mode];
  // The step first spends one switch spin, then checks for a drop: a running sequence uses the
  // (much rarer) restack chance only if a spin is still left after that.
  const dropN = state.switch.spins >= 2 ? tables.RESTACK_DROP_CHANCE_ONE_IN[mode] : initial;
  const bag =
    mode === "S" ? (isBuy ? tables.SPINS_AWARD_BAG_S_BUY : tables.SPINS_AWARD_BAG_S) :
    mode === "R" ? (isBuy ? tables.SPINS_AWARD_BAG_R_BUY : tables.SPINS_AWARD_BAG_R) :
    state.betMode === "feature_spins" ? tables.SPINS_AWARD_BAG_FEATURE_SPINS : tables.SPINS_AWARD_BAG_BASE_AND_R;
  return { dropN, spinsN: bag.length, countN: tables.SYMBOL_COUNT_BAG.length };
}

/**
 * byN rules forcing a switch drop this step. spins / symbols: "max", "min", or null (left to
 * chance) for the award's spins and new-symbol count.
 */
function dropRules(state, { spins = null, symbols = null } = {}) {
  const d = switchDraws(state);
  const at = (how, n) => (how === "max" ? n - 1 : 0);
  const rules = [{ n: d.dropN, i: 0 }];
  if (spins) rules.push({ n: d.spinsN, i: at(spins, d.spinsN) });
  if (symbols) rules.push({ n: d.countN, i: at(symbols, d.countN) });
  return rules;
}

// ---------------------------------------------------------------------------------------
// Building a round

function makeCtx(state, infos, step) {
  const fs = state.freeSpin;
  const dropInfo = [...infos].reverse().find((i) => i.switchDrop);
  return {
    step,
    state,
    phase: state.phase,
    infos,
    last: infos[infos.length - 1],
    fsMode: fs ? fs.mode : null,
    fsDone: fs ? fs.fs : 0,
    totFs: fs ? fs.totFs : 0,
    switchSpins: state.switch.spins,
    // Which spin of the current switch sequence this is (1 = first), or 0 outside one.
    switchSpinNo: state.switch.spins > 0 && dropInfo ? dropInfo.switchTotal - state.switch.spins + 1 : 0,
    switchSeqLen: state.switch.spins > 0 && dropInfo ? dropInfo.switchTotal : 0,
    isLastFs: state.phase === "freespins" && state.switch.spins === 0 && fs.fs === fs.totFs - 1,
    retriggers: infos.filter((i) => i.retrigger).length,
    upgrades: infos.filter((i) => i.upgrade).length,
    met: (pred) => infos.some(pred),
  };
}

// Tries candidates for one step. spec: { accept(info, ctx), score?(info, ctx) (higher is
// better), force?(ctx), tries, pool (accepted candidates to compare when scoring), fallback }.
function searchStep(states, spec, ctx) {
  const tries = spec.tries ?? 3000;
  const pool = spec.pool ?? (spec.score ? 40 : 1);
  let best = null;
  let bestScore = -Infinity;
  let accepted = 0;
  for (let t = 0; t < tries && accepted < pool; t++) {
    const force = spec.force ? spec.force(ctx) : undefined;
    if (force === null) continue;
    seedCounter = (seedCounter + 1) >>> 0;
    const cand = tryStep(states, seedCounter, force, (i) => spec.accept(i, ctx));
    if (!cand) continue;
    accepted += 1;
    const score = spec.score ? Math.min(...cand.infos.map((i) => spec.score(i, ctx))) : 0;
    if (!best || score > bestScore) {
      best = cand;
      bestScore = score;
    }
  }
  if (!best && spec.fallback) return searchStep(states, spec.fallback, ctx);
  return best;
}

// scenario: { mode, plan(ctx) -> spec, final?(summary) -> bool, attempts }. Without a
// final check, a failed attempt would only repeat the same search, so it gets fewer.
function buildRound(scenario) {
  const attempts = scenario.attempts ?? (scenario.final ? 30 : 2);
  for (let a = 0; a < attempts; a++) {
    let states = PROFILES.map((p) => engine.createInitialRoundState(scenario.mode, BET, p));
    const values = [];
    const infos = PROFILES.map(() => []);
    const events = PROFILES.map(() => []);
    let ok = true;
    for (let step = 0; ; step++) {
      if (step > 400) { ok = false; break; }
      const ctx = makeCtx(states[0], infos[0], step);
      const spec = scenario.plan(ctx);
      const cand = spec && searchStep(states, spec, ctx);
      if (!cand) { ok = false; break; }
      values.push(...cand.values);
      cand.infos.forEach((info, k) => infos[k].push(info));
      cand.results.forEach((r, k) => events[k].push(...r.events));
      states = cand.results.map((r) => r.roundState);
      const finals = cand.results.map((r) => r.isRoundFinal);
      if (finals.some(Boolean)) {
        ok = finals.every(Boolean);
        break;
      }
    }
    if (!ok) continue;
    const summaries = infos.map(summarize);
    if (scenario.final && !summaries.every((s) => scenario.final(s))) continue;
    return { values, summaries, events };
  }
  return null;
}

module.exports = {
  PROFILES,
  BET,
  PAYLINES,
  initSearch,
  rand,
  pick,
  pickReels,
  C,
  merge,
  lineOf,
  scattersOn,
  rich,
  steer,
  switchDraws,
  dropRules,
  buildRound,
  summarize,
};
