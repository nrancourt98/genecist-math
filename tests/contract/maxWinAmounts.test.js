// No amount the events show goes past the 10,000x cap, on every Max Win round we can replay:
// the presets that reach the cap, and seeded Super and Bonus rounds that do. The spin that
// reaches the cap has its line wins cut to what's left under it (wins/wincap.js,
// capWinEntries), so a frontend adding up setWin per board, or showing setTotalWin, stops at
// the cap. The payout was already capped before; this only covers what's shown.

const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../../project/engine");
const { WINCAP_CENTI } = require("../../project/engine/wins/wincap");
const { presets } = require("../../presets/genecist-presets.json");

function presetRound(preset, rtp) {
  const values = preset.data[0].random;
  let i = 0;
  const rng = engine.createRngFromUint32Source(() => values[Math.min(i++, values.length - 1)] >>> 0);
  return engine.resolveFullRound(engine.createInitialRoundState("base", 100, engine.resolveRtpProfile(rtp)), rng);
}

function seededRound(mode, rtp, seed) {
  return engine.resolveFullRound(engine.createInitialRoundState(mode, 100, engine.resolveRtpProfile(rtp)), engine.createLocalPrng(seed));
}

function assertWithinCap(events, label) {
  let setWinSum = 0;
  for (const [i, e] of events.entries()) {
    const at = `${label}, event ${i} (${e.type})`;
    if (e.type === "winInfo") {
      assert.ok(e.totalWin <= WINCAP_CENTI, `${at}: totalWin ${e.totalWin}`);
      assert.equal(e.wins.reduce((s, w) => s + w.win, 0), e.totalWin, `${at}: lines add up to totalWin`);
      for (const w of e.wins) {
        assert.ok(w.win > 0, `${at}: a line paying 0`);
        assert.equal(w.meta.winWithoutMult, w.win, `${at}: winWithoutMult`);
      }
      assert.equal(events[i + 1].type, "setWin", `${at}: followed by setWin`);
      assert.equal(events[i + 1].amount, e.totalWin, `${at}: setWin says the same`);
    }
    if (e.type === "setWin") {
      setWinSum += e.amount;
      assert.ok(setWinSum <= WINCAP_CENTI, `${at}: setWin adds up to ${setWinSum}`);
    }
    if (["setTotalWin", "freeSpinEnd", "finalWin"].includes(e.type)) {
      assert.ok(e.amount <= WINCAP_CENTI, `${at}: amount ${e.amount}`);
    }
  }
  return setWinSum;
}

test("the Max Win presets show no amount past the cap, and their wins add up to exactly 10,000x", () => {
  let capped = 0;
  for (const rtp of ["96", "94"]) {
    for (const preset of presets) {
      const { events, winDeltaCenti } = presetRound(preset, rtp);
      if (!events.some((e) => e.type === "wincap")) continue;
      capped++;
      const label = `"${preset.name}" at ${rtp}`;
      assert.equal(winDeltaCenti, WINCAP_CENTI, `${label}: payout`);
      assert.equal(assertWithinCap(events, label), WINCAP_CENTI, `${label}: setWin adds up to the cap`);
      const total = events.filter((e) => e.type === "setTotalWin").at(-1);
      assert.equal(total.amount, WINCAP_CENTI, `${label}: last setTotalWin`);
    }
  }
  assert.equal(capped, 12, "the 6 Max Win presets at both RTPs");
});

test("seeded Super and Bonus rounds that reach the cap show no amount past it", () => {
  // Seeds found by searching (2026-12-28); each reaches the cap on the certified engine.
  const rounds = [
    ["super", "96", 140000782], ["super", "96", 140000975], ["super", "96", 140001679],
    ["super", "94", 240000238], ["super", "94", 240001495], ["bonus", "94", 230000533],
  ];
  for (const [mode, rtp, seed] of rounds) {
    const { events, winDeltaCenti } = seededRound(mode, rtp, seed);
    const label = `${mode} ${rtp} seed ${seed}`;
    assert.ok(events.some((e) => e.type === "wincap"), `${label}: reaches the cap`);
    assert.equal(winDeltaCenti, WINCAP_CENTI, `${label}: payout`);
    assert.equal(assertWithinCap(events, label), WINCAP_CENTI, `${label}: setWin adds up to the cap`);
  }
});

test("rounds under the cap keep every line win as the paytable pays it", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { events } = seededRound("super", "96", 500000 + seed);
    if (events.some((e) => e.type === "wincap")) continue;
    const shown = events.filter((e) => e.type === "setWin").reduce((s, e) => s + e.amount, 0);
    const finalWin = events.at(-1).amount;
    assert.equal(shown, finalWin, `seed ${seed}: setWin adds up to the round's win`);
  }
});
