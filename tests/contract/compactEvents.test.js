// Contract test for the compact round format, "genecist-compact-1": the backend's encoder
// (project/backend/src/compactEvents.js) against publish/frontend/genecist-compact-events.ts, the
// very file the frontend copies to expand a compact round. The rule: every round expands back to
// exactly the standard-format round, as JSON, key order included. Also checked against the
// encoder's own mirror of the decoder, which it uses to check each event before sending it.
//
// The TypeScript file is loaded with Node's built-in type stripping (Node 22.18+ / 23.6+); on an
// older Node those tests are skipped, and the mirror tests still run.
process.env.ENABLE_GOD_MODE = "1";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const engine = require("../../project/engine");
const mirror = require("../../project/backend/src/compactEvents");
const { handlePlay } = require("../../project/backend/src/playHandler");
const { presets } = require("../../presets/genecist-presets.json");

const TS_DECODER = path.join(__dirname, "../../publish/frontend/genecist-compact-events.ts");
let frontend = null;
let skipFrontend = false;
try {
  frontend = require(TS_DECODER);
} catch (err) {
  skipFrontend = `can't load ${path.basename(TS_DECODER)} on Node ${process.version}: ${err.message}`;
}

const json = (v) => JSON.stringify(v);
const decoders = [["backend mirror", mirror], ...(frontend ? [["frontend file", frontend]] : [])];

// A complete round on a seeded stream, so a failure can be replayed.
function round(mode, rtp, seed) {
  const rng = engine.createLocalPrng(seed);
  const state = engine.createInitialRoundState(mode, 100, engine.resolveRtpProfile(rtp));
  const { events, winDeltaCenti } = engine.resolveFullRound(state, rng);
  return { events, bet: 100, totalWin: engine.centiMultiplierToCents(winDeltaCenti, 100) };
}

// A preset's round in base mode, its god values drained in order and the last one held, as godMode.js does.
function presetRound(preset, rtp) {
  const values = preset.data[0].random;
  let i = 0;
  const rng = engine.createRngFromUint32Source(() => values[Math.min(i++, values.length - 1)] >>> 0);
  const { events } = engine.resolveFullRound(engine.createInitialRoundState("base", 100, engine.resolveRtpProfile(rtp)), rng);
  return { events, bet: 100, totalWin: 0 };
}

function assertRoundTrip(resp, label) {
  const packed = mirror.compactRoundResp(resp);
  assert.equal(packed.events_format, mirror.COMPACT_FORMAT, `${label}: not compacted`);
  for (const [name, dec] of decoders) {
    assert.equal(json(dec.expandRoundResp(packed)), json(resp), `${label}: the ${name} doesn't give the round back`);
  }
  return packed;
}

test("the frontend's TypeScript decoder loads", { skip: skipFrontend }, () => {
  assert.equal(frontend.COMPACT_FORMAT, mirror.COMPACT_FORMAT);
});

test("every mode at both profiles: each round expands back to exactly the standard round", () => {
  let standardBytes = 0;
  let compactBytes = 0;
  for (const mode of ["base", "baseplus", "feature_spins", "bonus", "super"]) {
    for (const rtp of [96, 94]) {
      for (let seed = 1; seed <= 120; seed++) {
        const resp = round(mode, rtp, seed * 7919 + rtp);
        const packed = assertRoundTrip(resp, `${mode} ${rtp} seed ${seed}`);
        if (mode === "bonus" || mode === "super") {
          standardBytes += json(resp).length;
          compactBytes += json(packed).length;
        }
      }
    }
  }
  // Bought bonuses, the rounds that run long: well over half the bytes go.
  assert.ok(compactBytes < standardBytes / 2.5, `compact ${compactBytes} vs standard ${standardBytes}`);
});

test("all 168 presets expand back exactly; the Max Win ones fit well inside the runner's limit", () => {
  assert.equal(presets.length, 168);
  for (const rtp of [96, 94]) {
    for (const preset of presets) {
      const resp = presetRound(preset, rtp);
      const packed = assertRoundTrip(resp, `${preset.name} at ${rtp}`);
      if (preset.name.includes("Max Win") && !preset.name.startsWith("Chance x2")) {
        assert.ok(json(resp).length > mirror.RESPONSE_LIMIT_BYTES, `${preset.name}: expected over the limit in the standard format`);
        assert.ok(json(packed).length < 40 * 1024, `${preset.name}: ${json(packed).length} bytes compact`);
      }
    }
  }
});

test("values that don't fit a packed form are sent as they are and still expand back exactly", () => {
  const positions = (rows, from = 0) => rows.map((row, i) => ({ reel: from + i, row }));
  const meta = (lineIndex, win, multiplier = 1) => ({ lineIndex, multiplier, winWithoutMult: win, globalMult: 1, lineMultiplier: 1 });
  const resp = {
    events: [
      {
        type: "reveal",
        board: [
          [{ name: "L1" }, { name: "W", wild: true }, { name: "S", scatter: true }],
          [{ name: "W" }, { name: "SW", switch: true }, { name: "H1", sticky: true }], // an unknown flag
          [{ name: "A,B" }, { name: "=X" }, { name: "H2" }], // names that clash with the syntax
        ],
        paddingPositions: [1, 2, 3],
        gameType: "basegame",
        anticipation: [0, 1, 0], // not all zeros
      },
      { type: "reveal", board: [[{ name: "L1" }]], paddingPositions: [0], gameType: "freegame", anticipation: [0, 0] }, // wrong length
      { type: "reveal", board: [[{ name: "L2" }]], paddingPositions: [0], gameType: "freegame" }, // no anticipation at all
      {
        type: "winInfo",
        totalWin: 400,
        wins: [
          { symbol: "H5", kind: 3, win: 100, positions: positions([0, 1, 2]), meta: meta(4, 100) }, // canonical
          { symbol: "H4", kind: 3, win: 200, positions: positions([0, 0, 0]), meta: meta(1, 100, 2) }, // a multiplier
          { symbol: "H3", kind: 2, win: 50, positions: positions([1, 1], 1), meta: meta(2, 50) }, // not from reel 0
          { symbol: "H2", kind: 3, win: 50, positions: positions([0, 0]), meta: meta(3, 50) }, // kind != positions
          { symbol: "H1", kind: 2, win: 12.5, positions: positions([0, 0]), meta: meta(5, 12.5) }, // a fraction
        ],
      },
      { type: "switchingSymbols", switchedSymbols: [{ reel: 1, row: 2, symbol: "H5" }, { reel: 1, row: 3, symbol: "H5", extra: 1 }] },
      { type: "setWin", amount: 400, winLevel: 2 },
    ],
    bet: 100,
    totalWin: 400,
  };
  const packed = assertRoundTrip(resp, "hand-made round");

  const [reveal, short, bare, winInfo, switching] = packed.events;
  assert.deepEqual(reveal.board[0], "L1,W,S");
  assert.deepEqual(reveal.board[1], ["=W", "SW", { name: "H1", sticky: true }]);
  assert.deepEqual(reveal.board[2], [{ name: "A,B" }, { name: "=X" }, "H2"]);
  assert.deepEqual(reveal.anticipation, [0, 1, 0]);
  assert.deepEqual(short.anticipation, [0, 0]);
  assert.equal("anticipation" in bare, false);
  assert.equal(winInfo.wins[0], "H5,100,4,012");
  assert.equal(winInfo.wins[4], "H1,12.5,5,00");
  for (const i of [1, 2, 3]) assert.equal(typeof winInfo.wins[i], "object", `win ${i} should stay an object`);
  assert.deepEqual(switching.switchedSymbols, ["1,2,H5", { reel: 1, row: 3, symbol: "H5", extra: 1 }]);
});

test("a round with an event that would not expand back exactly is not compacted at all", () => {
  // A standard event never holds a string cell; if one did, expanding would change it.
  const resp = { events: [{ type: "updateBoard", board: [["L1", { name: "L2" }]] }], bet: 100, totalWin: 0 };
  assert.equal(mirror.compactRoundResp(resp), resp);
});

test("expandCompactRounds covers play, init with an open round and replay, and passes anything else through", () => {
  const resp = round("bonus", 96, 42);
  const packed = mirror.compactRoundResp(resp);
  for (const [name, dec] of decoders) {
    const play = { round: {}, finance: [], resp: packed, final: false };
    assert.equal(json(dec.expandCompactRounds(play)), json({ ...play, resp }), `${name}: play`);

    const init = { balance: 1, state: { round_id: "r", resp: packed }, resp: { math_version: "1.1.2" } };
    assert.equal(json(dec.expandCompactRounds(init)), json({ ...init, state: { ...init.state, resp } }), `${name}: init`);

    const replay = { balance: 1, steps: [{ final: false, resp: packed, req: { bet: 100 } }, { final: true, resp: { events: [], bet: 100, totalWin: 0 } }] };
    const expanded = dec.expandCompactRounds(replay);
    assert.equal(json(expanded.steps[0].resp), json(resp), `${name}: replay`);
    assert.equal(expanded.steps[1], replay.steps[1], `${name}: a standard step is left as it is`);

    const standard = { round: {}, resp, final: true };
    assert.equal(dec.expandCompactRounds(standard), standard, `${name}: a standard result is the same object`);
    for (const other of [null, undefined, 0, "x", [], { state: null }, { steps: [null, 1] }]) {
      assert.equal(dec.expandCompactRounds(other), other, `${name}: ${json(other)}`);
    }
  }
});

test("the play handler sends a Max Win round compact and under the limit, and a normal round as it was", async () => {
  const log = console.log;
  console.log = () => {};
  try {
    const maxWin = presets.find((p) => p.name === "Free Spins - Max Win during Switch Spins");
    const config = { rtp: 96, purchased_features: [] };
    const big = await handlePlay({ round: {}, game: {}, req: { bet: 100, bet_type: "bet" }, config, god_data: { random: maxWin.data[0].random } });
    assert.equal(big.resp.events_format, mirror.COMPACT_FORMAT);
    const body = json({ jsonrpc: "2.0", id: "1", result: big });
    assert.ok(body.length < mirror.RESPONSE_LIMIT_BYTES / 2, `${body.length} bytes`);
    assert.equal(json(mirror.expandRoundResp(big.resp).events), json(presetRound(maxWin, 96).events));

    const small = await handlePlay({ round: {}, game: {}, req: { bet: 100, bet_type: "bet" }, config, god_data: { random: presets[0].data[0].random } });
    assert.equal("events_format" in small.resp, false);
    assert.ok(json(small).length < mirror.COMPACT_ABOVE_BYTES);
  } finally {
    console.log = log;
  }
});
