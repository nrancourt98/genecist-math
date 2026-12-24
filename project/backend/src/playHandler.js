// The `play` JSON-RPC method. Every call resolves a complete round (resolveFullRound) and
// returns all of its events, with the bet charged and the whole win credited in finance.
//
// A round without free spins (a regular spin, Switch Spins included) ends there:
// final: true, round: {}. One play call per spin, as BGaming requires for base-game spins
// (QA report, 2026-12: two calls are for multi-step bonus games only).
//
// A round with free spins (triggered or bought) stays open, in two steps:
//
// Step 1 — computation: final: false. A small sentinel stored in `round` keeps the
//   runner's lock open while the frontend plays the free spins out.
//
// Step 2 — confirm: frontend sends a second play call after finishing animations.
//   Backend detects awaiting_confirm, returns final: true with round: {} and
//   win_change: 0 (already applied in step 1). Runner releases the round lock.
//
// Disconnect recovery: if the player disconnects between steps, the runner preserves
// the sentinel in state_lock. On re-init, the runner returns the open round, and the
// frontend finishes it with the confirm call.
//
// The frontend sends the confirm call only when step 1 says final: false, so it follows
// whichever shape the backend picks.
//
// A step-1 response too big for the runner's 100 KB limit carries its round in the compact form
// instead (compactEvents.js), which the frontend expands back into the standard one.

const {
  resolveFullRound,
  createInitialRoundState,
  isFreshRound,
  resolveRtpProfile,
  BET_MODE_COST_MULTIPLIER,
  VALID_BET_MODES,
  centiMultiplierToCents,
} = require("../../engine");
const { resolveWithRemoteRng } = require("./rng/rngClient");
const { maybeCreateGodRng } = require("./godMode");
const { compactIfTooBig } = require("./compactEvents");

// req.purchased_feature carries one of BGaming's feature keys (Technical Documentation,
// "Buy bonus"; QA report 2026-12), on every round that uses a feature: once for a buy, on
// each spin for a "chance" mode. The operator enables each key per session in
// config.purchased_features, and a key that isn't enabled is refused.
const FEATURE_TO_BET_MODE = {
  bonus_buy:         "bonus",         // Regular Bonus buy, 100x: R-mode free spins, buy reels
  high_freespin_buy: "super",         // Super Bonus buy, 300x: S-mode free spins, buy reels
  freespin_chance:   "feature_spins", // Mutation Spins, 20x a spin: a switch drop on every spin
  bonus_chance:      "baseplus",      // Ante Bet, 1.25x a spin: better free-spin chance
};
// BGaming keys Genecist has no feature for: freespin_buy, freespin_and_bonus_chance.

// The names frontend 1.0.3 and older sent (runner_cli's old example names, our own buy_*
// names, and the custom req.bet_mode "baseplus" for the ante), read as the BGaming key for
// the same feature, so an older frontend keeps working while BGaming's environments update.
// Remove once no environment runs a frontend older than 1.0.4.
const LEGACY_FEATURE_KEYS = {
  buy_bonus:            "bonus_buy",
  buy_super:            "high_freespin_buy",
  buy_bonus_and_chance: "high_freespin_buy",
  buy_feature_spins:    "freespin_chance",
  buy_chance:           "freespin_chance",
};

// The BGaming feature key the request asks for, or null for a plain spin.
function requestedFeature(req) {
  if (req.purchased_feature) return LEGACY_FEATURE_KEYS[req.purchased_feature] ?? req.purchased_feature;
  if (req.bet_mode === "baseplus") return "bonus_chance";
  return null;
}

// The engine bet mode for a round's first call. `enabled` is config.purchased_features; the
// check is skipped only if the runner sends no list at all. A legacy name passes when the list
// holds either it or its BGaming key (an old runner config lists the old names).
function resolveBetMode(req, enabled) {
  const feature = requestedFeature(req);
  if (!feature) return "base";
  const mode = FEATURE_TO_BET_MODE[feature];
  if (!mode) throw new Error(`Unknown purchased_feature: ${req.purchased_feature}`);
  if (Array.isArray(enabled) && !enabled.includes(feature) && !enabled.includes(req.purchased_feature)) {
    throw new Error(`purchased_feature ${feature} is not enabled for this session`);
  }
  return mode;
}

async function handlePlay(params) {
  const { round, game, req, config, god_data } = params;

  // Step 2: frontend signals it has finished animating — close the round
  if (round?.awaiting_confirm) {
    console.log(`[play] confirm betAmountCents=${round.betAmountCents} winChangeCents=${round.winChangeCents}`);
    return {
      round: {},
      game: game || {},
      finance: [{ type: "betting", bet: 0, base: round.betAmountCents, win_change: 0 }],
      resp: { events: [], bet: round.betAmountCents, totalWin: round.winChangeCents },
      final: true,
    };
  }

  // Step 1: resolve the full round and deliver all events
  const fresh = isFreshRound(round);
  console.log(`[play] req.bet=${req.bet} purchased_feature=${req.purchased_feature ?? "-"} rtp=${config?.rtp ?? "-"} fresh=${fresh}`);

  const betAmountCents = Math.trunc(Number(req.bet));
  // config.rtp picks the RTP profile (see engine/config/rtpProfiles.js); it's stored in the
  // round state, so a resumed round keeps the profile it started with.
  const roundState = fresh
    ? createInitialRoundState(resolveBetMode(req, config?.purchased_features), betAmountCents, resolveRtpProfile(config?.rtp))
    : round;

  // Read before resolving: a round resumed mid-feature has no freeSpinTrigger of its own.
  const resumesFreeSpins = roundState.phase === "freespins";

  // resolveFullRound mutates the state it's given, so each attempt gets its own copy: the
  // RNG client resolves the round again from the start if it runs out of prefetched numbers.
  const resolveOn = (rng) => resolveFullRound(structuredClone(roundState), rng);
  const isBonusMode = roundState.betMode === "bonus" || roundState.betMode === "super";
  const godRng = maybeCreateGodRng(god_data);
  const { events, winDeltaCenti } = godRng
    ? resolveOn(godRng)
    : await resolveWithRemoteRng(isBonusMode ? 800 : 600, resolveOn);
  const hasFreeSpins = resumesFreeSpins || events.some((e) => e.type === "freeSpinTrigger");

  const winChangeCents = centiMultiplierToCents(winDeltaCenti, roundState.betAmountCents);
  const costMultiplier = BET_MODE_COST_MULTIPLIER[roundState.betMode];

  return compactIfTooBig({
    round: hasFreeSpins ? { awaiting_confirm: true, betAmountCents: roundState.betAmountCents, winChangeCents } : {},
    game: game || {},
    finance: [{
      type: "betting",
      bet: fresh ? -Math.round(betAmountCents * costMultiplier) : 0,
      base: betAmountCents,
      win_change: winChangeCents,
    }],
    resp: { events, bet: roundState.betAmountCents, totalWin: winChangeCents },
    final: !hasFreeSpins,
  });
}

module.exports = { handlePlay, resolveBetMode, VALID_BET_MODES };