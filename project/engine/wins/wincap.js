// One shared wincap check, called from the step-function after every spin's win is
// tallied (any phase) - the Python source repeats this block 4 times near-verbatim
// across its loop functions; the port does not. See docs/game-design-spec.md "Win cap".

const WINCAP_MULTIPLIER = 10000; // game_config.py:23 (self.wincap = 10000.0)
const WINCAP_CENTI = WINCAP_MULTIPLIER * 100; // 1,000,000

/**
 * If the round's cumulative win (basegame + freegame) has reached or crossed the cap,
 * clip it down to exactly the cap, immediately terminate any active switch sequence
 * and free-spin feature, and return the wincap event to emit. Returns null untouched
 * otherwise.
 *
 * Clips the excess out of whichever bucket is "live" for the current phase
 * (freegameWinsCenti while phase is "freespins", basegameWinsCenti otherwise). This is
 * safe from going negative because this check runs every single spin: if
 * basegameWinsCenti alone could ever reach the cap, the round would already have been
 * capped-and-terminated while still in the base phase, before any free-spin phase could
 * begin - so by the time phase is "freespins", basegameWinsCenti is guaranteed < cap,
 * which guarantees freegameWinsCenti > excess.
 *
 * @param {{phase: string, basegameWinsCenti: number, freegameWinsCenti: number, cappedWin: boolean, switch: {spins: number}, freeSpin: object|null}} roundState
 * @returns {{type: "wincap", amount: number}|null}
 */
function checkWincap(roundState) {
  const total = roundState.basegameWinsCenti + roundState.freegameWinsCenti;
  if (total < WINCAP_CENTI) return null;

  const excess = total - WINCAP_CENTI;
  if (roundState.phase === "freespins") {
    roundState.freegameWinsCenti -= excess;
  } else {
    roundState.basegameWinsCenti -= excess;
  }

  roundState.cappedWin = true;
  roundState.switch.spins = 0;
  roundState.freeSpin = null;
  // The wincap check is the one place that definitively knows the round must end right
  // now, in any phase - set "done" directly here rather than leaving it to the caller's
  // downstream phase-transition logic, which only runs in the absence of a cap hit.
  roundState.phase = "done";

  return { type: "wincap", amount: WINCAP_CENTI };
}

/**
 * Cut one spin's line wins down to what's left under the cap, so no amount the events
 * show goes past it: the spin's `winInfo` and `setWin`, and the `setTotalWin` running
 * total. checkWincap still ends the round; the payout is the same as when only the total
 * was cut, and nothing is drawn from the RNG.
 *
 * Lines keep the evaluator's order. Each is paid in full while there's room, the one that
 * reaches the cap gets what's left, and any after it are dropped, since they'd pay 0.
 * Entries that fit are returned as they are.
 *
 * @param {object[]} winEntries - from buildWinEntries (win always equals meta.winWithoutMult)
 * @param {number} headroomCenti - the cap minus the round's win before this spin
 * @returns {object[]}
 */
function capWinEntries(winEntries, headroomCenti) {
  const total = winEntries.reduce((sum, entry) => sum + entry.win, 0);
  if (total <= headroomCenti) return winEntries;

  const capped = [];
  let left = Math.max(0, headroomCenti);
  for (const entry of winEntries) {
    if (left === 0) break;
    const win = Math.min(entry.win, left);
    left -= win;
    capped.push({ ...entry, win, meta: { ...entry.meta, winWithoutMult: win } });
  }
  return capped;
}

module.exports = { WINCAP_MULTIPLIER, WINCAP_CENTI, checkWincap, capWinEntries };
