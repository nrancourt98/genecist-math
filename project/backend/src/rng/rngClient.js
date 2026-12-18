// Prefetches raw u32 numbers from BGaming's RNG microservice, then serves the engine's
// synchronous RngInterface draws from that buffer - see docs/architecture.md "RNG
// abstraction" and docs/bgaming-compliance.md "RNG". The engine itself never awaits
// anything; playHandler.js resolves a round through resolveWithRemoteRng, which waits for
// the numbers to land *before* invoking resolveFullRound.
//
// randInt/randRange/randBool/pickFromBag are trivially derived from a single raw u32
// each, so they're served straight from the buffer. sampleWithoutReplacement/shuffle are
// derived locally too (via the same shared deriveRng math localPrng.js uses) rather than
// calling the RNG service's own separate "sample"/"shuffle" methods - this keeps the
// RNG traffic to a few bulk "rand" calls per round instead of one call per feature
// decision, while every underlying bit still genuinely originates from the RNG service.

const crypto = require("crypto");
const { createRngFromUint32Source } = require("../../../engine");

const RNG_URL = process.env.RNG_URL || "http://localhost:4002/api";

// How many numbers a round draws has no fixed bound: a base spin draws ~13, a bought bonus
// ~285 (median), and long free-spin sessions with retriggers and switch sequences pass
// 1,500 (measured 2026-12-18 on the no-wild-multiplier math: about 2% of Regular Bonus
// rounds draw more than 800). So the backend prefetches enough for most rounds
// (playHandler.js passes 600 for base rounds and 800 for bonus/super), and when a round runs
// out it fetches RNG_MAX_BATCH more and resolves the round again from the start over the
// longer buffer. The engine is deterministic given its numbers, so the replay draws the same
// numbers in the same order and the outcome is the one an unlimited stream gives: the
// distribution the certification simulates, with no number skipped or reused out of order.
// The RNG service caps individual requests at 200, so fetches are split into calls of at
// most that many and concatenated.
const RNG_MAX_BATCH = 200;
const DEFAULT_BATCH_SIZE = 600;
// A round that needs more than this is a bug (no round measured comes close), not bad luck.
const MAX_NUMBERS_PER_ROUND = 20000;

// Thrown by a buffer-backed rng when the round needs more numbers than were fetched.
class RngBufferExhausted extends Error {
  constructor(size) {
    super(`rngClient: the round needs more than the ${size} prefetched RNG numbers`);
    this.name = "RngBufferExhausted";
  }
}

async function fetchRandomBatch(qty) {
  const response = await fetch(RNG_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: crypto.randomUUID(),
      method: "rand",
      params: { type: "u32", qty },
    }),
  });
  const body = await response.json();
  if (!Array.isArray(body.result) || body.result.length !== qty) {
    throw new Error(`rngClient: RNG service returned an unexpected "rand" result: ${JSON.stringify(body)}`);
  }
  return body.result;
}

async function fetchNumbers(qty) {
  const numbers = [];
  let remaining = qty;
  while (remaining > 0) {
    const batchSize = Math.min(remaining, RNG_MAX_BATCH);
    numbers.push(...(await fetchRandomBatch(batchSize)));
    remaining -= batchSize;
  }
  return numbers;
}

/**
 * Resolves a round over numbers from the RNG service: `resolve` gets an RngInterface, and
 * is called again from the start, with RNG_MAX_BATCH more numbers behind the same ones,
 * each time it runs out. `resolve` must be deterministic given its rng and keep nothing
 * from a failed attempt (give each call a fresh copy of any state it mutates).
 *
 * @template T
 * @param {number} qty - numbers to prefetch before the first attempt
 * @param {(rng: import("../../../engine/rng/rngInterface")) => T} resolve
 * @returns {Promise<T>} what `resolve` returned on the attempt that finished
 */
async function resolveWithRemoteRng(qty, resolve) {
  const numbers = await fetchNumbers(Math.min(qty, MAX_NUMBERS_PER_ROUND));
  for (;;) {
    let cursor = 0;
    const rng = createRngFromUint32Source(() => {
      if (cursor >= numbers.length) throw new RngBufferExhausted(numbers.length);
      return numbers[cursor++];
    });
    try {
      return resolve(rng);
    } catch (err) {
      if (!(err instanceof RngBufferExhausted) || numbers.length >= MAX_NUMBERS_PER_ROUND) throw err;
      numbers.push(...(await fetchNumbers(Math.min(RNG_MAX_BATCH, MAX_NUMBERS_PER_ROUND - numbers.length))));
    }
  }
}

module.exports = {
  resolveWithRemoteRng,
  RngBufferExhausted,
  RNG_URL,
  RNG_MAX_BATCH,
  DEFAULT_BATCH_SIZE,
  MAX_NUMBERS_PER_ROUND,
};
