const test = require("node:test");
const assert = require("node:assert/strict");
const { markWilds, buildWinEntries } = require("../../project/engine/wins/winEntries");
const { evaluateLines } = require("../../project/engine/wins/lineEvaluator");

const LINE = [{ reel: 0, row: 0 }, { reel: 1, row: 0 }, { reel: 2, row: 0 }];

test("markWilds flags only W cells, and adds no multiplier", () => {
  const board = [
    [{ name: "W" }, { name: "H1" }],
    [{ name: "L2" }, { name: "W" }],
  ];
  markWilds(board);
  assert.deepEqual(board, [
    [{ name: "W", wild: true }, { name: "H1" }],
    [{ name: "L2" }, { name: "W", wild: true }],
  ]);
});

test("markWilds is idempotent (it runs again after switch replacement)", () => {
  const board = [[{ name: "W", wild: true }, { name: "W" }]];
  markWilds(board);
  markWilds(board);
  assert.deepEqual(board, [[{ name: "W", wild: true }, { name: "W", wild: true }]]);
});

test("buildWinEntries pays the paytable value and keeps the event shape with every multiplier at 1", () => {
  const entries = buildWinEntries([{ lineIndex: 3, symbol: "H3", kind: 3, payoutCenti: 150, positions: LINE }]);
  assert.deepEqual(entries, [{
    symbol: "H3",
    kind: 3,
    win: 150,
    positions: LINE,
    meta: { lineIndex: 3, multiplier: 1, winWithoutMult: 150, globalMult: 1, lineMultiplier: 1 },
  }]);
});

test("a wild on a winning line substitutes without multiplying the win", () => {
  // Line 3 is the middle row (row 2) on every reel - see config/paylines.js.
  const col = (name) => [{ name: "L1" }, { name: "L2" }, { name, wild: name === "W" }, { name: "L3" }, { name: "L4" }];
  const withWilds = [col("W"), col("W"), col("H3"), col("H3"), col("L5"), col("L5")];
  const without = [col("H3"), col("H3"), col("H3"), col("H3"), col("L5"), col("L5")];
  const pay = (board) => buildWinEntries(evaluateLines(board)).find((e) => e.meta.lineIndex === 3);
  assert.deepEqual(pay(withWilds), pay(without));
  assert.equal(pay(withWilds).win, 400); // H3 4-of-a-kind = 4x bet
});
