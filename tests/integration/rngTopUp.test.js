// The live RNG path: playHandler.js -> rngClient.js -> a fake RNG service over HTTP that
// serves a reproducible stream. A round that needs more numbers than the backend
// prefetches must be topped up and resolved again from the start, ending exactly as the
// same round on an unlimited stream (what the certification simulates). RNG_URL is read
// when rngClient.js loads, so the fake service's port is fixed before anything requires it.
const http = require("node:http");
const crypto = require("node:crypto");

const PORT = 40000 + (process.pid % 20000);
process.env.RNG_URL = `http://127.0.0.1:${PORT}/api`;
delete process.env.ENABLE_GOD_MODE;

const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../../project/engine");
const { handlePlay } = require("../../project/backend/src/playHandler");
const { expandRoundResp } = require("../../project/backend/src/compactEvents");
const {
  resolveWithRemoteRng,
  RNG_MAX_BATCH,
  MAX_NUMBERS_PER_ROUND,
} = require("../../project/backend/src/rng/rngClient");

// Number i of stream `seed`: a fixed, well-mixed u32, so a round can be replayed exactly.
const streamValue = (seed, i) => crypto.createHash("sha256").update(`${seed}:${i}`).digest().readUInt32BE(0);

// The fake RNG service serves `stream` from its start; reset() rewinds it to a new stream.
const service = { seed: 0, cursor: 0, calls: [] };
function reset(seed) {
  service.seed = seed;
  service.cursor = 0;
  service.calls = [];
}
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const { id, method, params } = JSON.parse(body);
    assert.equal(method, "rand");
    assert.ok(params.qty <= RNG_MAX_BATCH, `asked for ${params.qty}, over the service's cap`);
    service.calls.push(params.qty);
    const result = Array.from({ length: params.qty }, () => streamValue(service.seed, service.cursor++));
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
});
test.before(() => new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve)));
test.after(() => new Promise((resolve) => server.close(resolve)));

// A round resolved straight on stream `seed` with no limit, and how many numbers it drew.
function resolveUnlimited(betMode, rtp, seed) {
  let drawn = 0;
  const rng = engine.createRngFromUint32Source(() => streamValue(seed, drawn++));
  const state = engine.createInitialRoundState(betMode, 100, engine.resolveRtpProfile(rtp));
  return { ...engine.resolveFullRound(state, rng), drawn };
}

test("a Regular Bonus round that needs more than the 800 prefetched numbers is topped up and ends as on an unlimited stream", async () => {
  // About 2% of Regular Bonus rounds pass 800 draws: find the first such stream.
  let seed = 1;
  let expected;
  for (; seed < 2000; seed++) {
    expected = resolveUnlimited("bonus", 96, seed);
    if (expected.drawn > 800 + RNG_MAX_BATCH) break; // needs at least two top-ups
  }
  assert.ok(expected.drawn > 1000, "no long Regular Bonus round found to test with");

  reset(seed);
  const result = await handlePlay({
    round: {},
    game: {},
    req: { bet: 100, bet_type: "bet", purchased_feature: "bonus_buy" },
    config: { rtp: 96, purchased_features: ["bonus_buy"] },
  });

  // A round this long may come compact (over 80 KB): compared as the frontend sees it, expanded.
  // As JSON strings, so a mismatch fails fast instead of diffing thousands of objects.
  assert.equal(JSON.stringify(expandRoundResp(result.resp).events), JSON.stringify(expected.events));
  assert.equal(result.finance[0].bet, -10000);
  assert.equal(result.finance[0].win_change, engine.centiMultiplierToCents(expected.winDeltaCenti, 100));
  // 800 up front in calls of at most 200, then 200 per top-up until the round fits.
  const topUps = Math.ceil((expected.drawn - 800) / RNG_MAX_BATCH);
  assert.deepEqual(service.calls, [200, 200, 200, 200, ...Array(topUps).fill(200)]);
});

test("a round that fits in the prefetch makes no extra RNG calls", async () => {
  let seed = 1;
  for (; resolveUnlimited("base", 96, seed).drawn > 600; seed++);
  const expected = resolveUnlimited("base", 96, seed);

  reset(seed);
  const result = await handlePlay({
    round: {},
    game: {},
    req: { bet: 100, bet_type: "bet" },
    config: { rtp: 96, purchased_features: [] },
  });
  assert.deepEqual(result.resp.events, expected.events);
  assert.deepEqual(service.calls, [200, 200, 200]);
});

test("each attempt reads the same numbers from the start", async () => {
  reset(7);
  const attempts = [];
  const drawn = await resolveWithRemoteRng(10, (rng) => {
    const seen = [];
    attempts.push(seen); // a failed attempt throws partway: keep what it drew
    for (let i = 0; i < 450; i++) seen.push(rng.randInt(2 ** 30));
    return seen;
  });
  assert.deepEqual(attempts.map((a) => a.length), [10, 210, 410, 450]);
  assert.deepEqual(service.calls, [10, 200, 200, 200]);
  for (const a of attempts) assert.deepEqual(a, drawn.slice(0, a.length));
});

test("an error other than running out is not retried", async () => {
  reset(7);
  await assert.rejects(
    resolveWithRemoteRng(10, () => { throw new TypeError("engine bug"); }),
    { name: "TypeError", message: "engine bug" },
  );
  assert.deepEqual(service.calls, [10]);
});

test("a round that never finishes stops at MAX_NUMBERS_PER_ROUND instead of looping", async () => {
  reset(7);
  await assert.rejects(
    resolveWithRemoteRng(600, (rng) => { for (;;) rng.randInt(10); }),
    { name: "RngBufferExhausted" },
  );
  assert.equal(service.calls.reduce((a, b) => a + b, 0), MAX_NUMBERS_PER_ROUND);
});
