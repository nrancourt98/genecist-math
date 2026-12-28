const test = require("node:test");
const assert = require("node:assert/strict");
const { WINCAP_CENTI, checkWincap, capWinEntries } = require("../../project/engine/wins/wincap");

function entry(win, lineIndex) {
  return {
    symbol: "H1",
    kind: 3,
    win,
    positions: [{ reel: 0, row: 0 }, { reel: 1, row: 0 }, { reel: 2, row: 0 }],
    meta: { lineIndex, multiplier: 1, winWithoutMult: win, globalMult: 1, lineMultiplier: 1 },
  };
}

function baseRoundState(overrides = {}) {
  return {
    phase: "base",
    basegameWinsCenti: 0,
    freegameWinsCenti: 0,
    cappedWin: false,
    switch: { spins: 3, symbols: ["L1"], wild: true },
    freeSpin: null,
    ...overrides,
  };
}

test("below the cap: returns null and leaves the round state untouched", () => {
  const state = baseRoundState({ basegameWinsCenti: WINCAP_CENTI - 100 });
  const event = checkWincap(state);
  assert.equal(event, null);
  assert.equal(state.basegameWinsCenti, WINCAP_CENTI - 100);
  assert.equal(state.cappedWin, false);
  assert.equal(state.switch.spins, 3); // untouched
});

test("exactly at the cap: triggers with zero excess to clip", () => {
  const state = baseRoundState({ basegameWinsCenti: WINCAP_CENTI });
  const event = checkWincap(state);
  assert.deepEqual(event, { type: "wincap", amount: WINCAP_CENTI });
  assert.equal(state.basegameWinsCenti, WINCAP_CENTI);
  assert.equal(state.cappedWin, true);
});

test("over the cap in base phase: clips the excess out of basegameWinsCenti", () => {
  const state = baseRoundState({ phase: "base", basegameWinsCenti: WINCAP_CENTI + 12345 });
  const event = checkWincap(state);
  assert.deepEqual(event, { type: "wincap", amount: WINCAP_CENTI });
  assert.equal(state.basegameWinsCenti + state.freegameWinsCenti, WINCAP_CENTI);
  assert.equal(state.basegameWinsCenti, WINCAP_CENTI); // freegameWinsCenti was 0, so the clip lands fully here
});

test("over the cap in freespins phase: clips the excess out of freegameWinsCenti, leaving basegame untouched", () => {
  const state = baseRoundState({
    phase: "freespins",
    basegameWinsCenti: 5000, // small leftover from the triggering base spin
    freegameWinsCenti: WINCAP_CENTI,
  });
  const event = checkWincap(state);
  assert.deepEqual(event, { type: "wincap", amount: WINCAP_CENTI });
  assert.equal(state.basegameWinsCenti, 5000); // untouched
  assert.equal(state.freegameWinsCenti, WINCAP_CENTI - 5000);
  assert.equal(state.basegameWinsCenti + state.freegameWinsCenti, WINCAP_CENTI);
});

test("hitting the cap forcibly terminates the active switch sequence and free-spin feature", () => {
  const state = baseRoundState({
    phase: "freespins",
    freegameWinsCenti: WINCAP_CENTI + 999,
    switch: { spins: 7, symbols: ["H2"], wild: false },
    freeSpin: { mode: "S", fs: 3, totFs: 10, reelSet: "FR1" },
  });
  checkWincap(state);
  assert.equal(state.switch.spins, 0);
  assert.equal(state.freeSpin, null);
});

test("never leaves a negative win bucket, even with a large excess", () => {
  const state = baseRoundState({ phase: "base", basegameWinsCenti: WINCAP_CENTI * 5 });
  checkWincap(state);
  assert.ok(state.basegameWinsCenti >= 0);
  assert.equal(state.basegameWinsCenti, WINCAP_CENTI);
});

test("capWinEntries: line wins that fit under the cap come back as they are", () => {
  const entries = [entry(500, 0), entry(300, 4)];
  assert.equal(capWinEntries(entries, 800), entries);
  assert.equal(capWinEntries(entries, 5000), entries);
  assert.equal(capWinEntries([], 0).length, 0);
});

test("capWinEntries: cuts the lines in order to what's left under the cap and drops the rest", () => {
  const entries = [entry(500, 0), entry(300, 4), entry(200, 7)];
  const capped = capWinEntries(entries, 650);
  assert.deepEqual(capped.map((e) => e.win), [500, 150]);
  assert.deepEqual(capped.map((e) => e.meta.winWithoutMult), [500, 150]);
  assert.deepEqual(capped.map((e) => e.meta.lineIndex), [0, 4]);
  assert.deepEqual(capped[1].positions, entries[1].positions);
  assert.deepEqual(entries.map((e) => e.win), [500, 300, 200], "the input entries are not changed");
});

test("capWinEntries: a cap landing exactly on a line's end keeps that line whole", () => {
  const capped = capWinEntries([entry(500, 0), entry(300, 4), entry(200, 7)], 800);
  assert.deepEqual(capped.map((e) => e.win), [500, 300]);
});

test("capWinEntries: no room left gives no lines", () => {
  assert.deepEqual(capWinEntries([entry(500, 0)], 0), []);
  assert.deepEqual(capWinEntries([entry(500, 0)], -100), []);
});
