const { WILD } = require("../config/symbols");

// Wilds substitute for every paying symbol and carry no multiplier. Wild multipliers
// (a weighted 2x-50x per wild in free spins, summed per line) were removed in 2026-12
// because the game has no way to display them - see docs/architecture.md's judgment-call
// log, "wild multipliers removed".

/**
 * Tag every "W" cell with the event schema's `wild: true` flag. Call after drawing a
 * board and again after switch-symbol replacement, which can create new W cells. Draws
 * nothing from the RNG.
 * @param {{name: string, wild?: boolean}[][]} board
 */
function markWilds(board) {
  for (const column of board) {
    for (const cellObj of column) {
      if (cellObj.name === WILD) cellObj.wild = true;
    }
  }
}

/**
 * Convert lineEvaluator's raw candidates into winInfo entries:
 * {symbol, kind, win, positions, meta: {lineIndex, multiplier, winWithoutMult, globalMult, lineMultiplier}}.
 * The meta multiplier fields stay in the shape (the frontend's event types expect them)
 * but are always 1, so win always equals winWithoutMult.
 * @param {ReturnType<import("./lineEvaluator").evaluateLines>} lineResults
 */
function buildWinEntries(lineResults) {
  return lineResults.map((candidate) => ({
    symbol: candidate.symbol,
    kind: candidate.kind,
    win: candidate.payoutCenti,
    positions: candidate.positions,
    meta: {
      lineIndex: candidate.lineIndex,
      multiplier: 1,
      winWithoutMult: candidate.payoutCenti,
      globalMult: 1,
      lineMultiplier: 1,
    },
  }));
}

module.exports = { markWilds, buildWinEntries };
