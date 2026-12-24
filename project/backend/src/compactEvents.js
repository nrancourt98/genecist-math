// Compact rounds: BGaming's runner refuses a backend response over 102,400 bytes (confirmed as a fixed
// limit by BGaming, 2026-12-23), and a long free-spin round runs past that in the standard event format
// (a Max Win round is about 180 KB, the longest bonus rounds 300 KB). So a play response that would be
// over COMPACT_ABOVE_BYTES carries its round in the compact form "genecist-compact-1" instead, which the
// frontend expands back into exactly the standard format the moment it arrives.
//
// The format and its decoder are publish/frontend/genecist-compact-events.ts, the file the frontend
// copies; the expand* functions below mirror it, so the backend can check each packed event before
// sending it. tests/contract/compactEvents.test.js runs that TypeScript file against this encoder on
// every kind of round, so the two can't drift apart. Change both together, with the frontend.
//
// What is packed (every other field and event is sent as it is):
// - board reels: one comma-separated string of cell codes, "L5,L5,S,L5,L5";
// - reveal.anticipation: 0 when it is all zeros, one per reel;
// - winInfo.wins: "symbol,win,lineIndex,rows" for a line win;
// - switchingSymbols.switchedSymbols: "reel,row,symbol".
// A value is packed only when expanding the packed form gives back the very same value (compared as
// JSON), a whole event is sent as it is if its packed form doesn't expand back to it, and the round is
// sent standard if any event can't be sent so that it expands back exactly. So a compact round always
// expands to exactly the round the standard format carries.

const COMPACT_FORMAT = "genecist-compact-1";
const RESPONSE_LIMIT_BYTES = 102400;
// Rounds above this are compacted. Below the limit with room to spare, so that the JSON-RPC envelope
// and any rounding in the size estimate never matter; about 97% of rounds stay in the standard format.
const COMPACT_ABOVE_BYTES = 80 * 1024;
// The JSON-RPC envelope app.js wraps the result in: {"jsonrpc":"2.0","id":<id>,"result":...}.
const ENVELOPE_BYTES = 64;

// -- Decoder mirror (publish/frontend/genecist-compact-events.ts) ------------------------------------

const FLAGGED = {
  W: { name: "W", wild: true },
  S: { name: "S", scatter: true },
  SW: { name: "SW", switch: true },
};

function expandCell(cell) {
  if (typeof cell !== "string") return cell;
  if (cell.startsWith("=")) return { name: cell.slice(1) };
  return FLAGGED[cell] ? { ...FLAGGED[cell] } : { name: cell };
}

function expandReel(reel) {
  return (typeof reel === "string" ? reel.split(",") : reel).map(expandCell);
}

function expandWin(win) {
  if (typeof win !== "string") return win;
  const [symbol, amount, lineIndex, rows] = win.split(",");
  return {
    symbol,
    kind: rows.length,
    win: Number(amount),
    positions: Array.from(rows, (row, reel) => ({ reel, row: Number(row) })),
    meta: { lineIndex: Number(lineIndex), multiplier: 1, winWithoutMult: Number(amount), globalMult: 1, lineMultiplier: 1 },
  };
}

function expandSwitchedSymbol(s) {
  if (typeof s !== "string") return s;
  const [reel, row, symbol] = s.split(",");
  return { reel: Number(reel), row: Number(row), symbol };
}

function expandEvent(event) {
  const out = { ...event };
  if (Array.isArray(event.board)) out.board = event.board.map(expandReel);
  if (event.type === "reveal" && Array.isArray(event.board) && event.anticipation === 0) {
    out.anticipation = event.board.map(() => 0);
  }
  if (event.type === "winInfo" && Array.isArray(event.wins)) out.wins = event.wins.map(expandWin);
  if (event.type === "switchingSymbols" && Array.isArray(event.switchedSymbols)) {
    out.switchedSymbols = event.switchedSymbols.map(expandSwitchedSymbol);
  }
  return out;
}

function expandRoundResp(resp) {
  if (!resp || resp.events_format !== COMPACT_FORMAT || !Array.isArray(resp.events)) return resp;
  const { events_format: _format, ...rest } = resp;
  return { ...rest, events: resp.events.map(expandEvent) };
}

// resp (play), state.resp (init with a round open), steps[].resp (replay); the same object if none is compact.
function expandCompactRounds(result) {
  if (!result || typeof result !== "object") return result;
  let out = result;
  const resp = expandRoundResp(result.resp);
  if (resp !== result.resp) out = { ...out, resp };
  if (result.state && typeof result.state === "object") {
    const stateResp = expandRoundResp(result.state.resp);
    if (stateResp !== result.state.resp) out = { ...out, state: { ...result.state, resp: stateResp } };
  }
  if (Array.isArray(result.steps)) {
    const steps = result.steps.map((s) => {
      if (!s || typeof s !== "object") return s;
      const stepResp = expandRoundResp(s.resp);
      return stepResp === s.resp ? s : { ...s, resp: stepResp };
    });
    if (steps.some((s, i) => s !== result.steps[i])) out = { ...out, steps };
  }
  return out;
}

// -- Encoder ---------------------------------------------------------------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A name or symbol can go into a comma-separated code only if it can't be mistaken for its syntax.
const codable = (s) => typeof s === "string" && s.length > 0 && !s.includes(",") && !s.startsWith("=");

function packCell(cell) {
  if (!cell || !codable(cell.name)) return cell;
  if (same(expandCell(cell.name), cell)) return cell.name;
  if (same(expandCell(`=${cell.name}`), cell)) return `=${cell.name}`;
  return cell;
}

function packReel(reel) {
  if (!Array.isArray(reel)) return reel;
  const cells = reel.map(packCell);
  const packed = cells.every((c) => typeof c === "string") ? cells.join(",") : cells;
  return same(expandReel(packed), reel) ? packed : reel;
}

function packWin(win) {
  if (!win || !codable(win.symbol) || !Array.isArray(win.positions)) return win;
  const rows = win.positions.map((p) => p?.row).join("");
  if (!/^\d+$/.test(rows)) return win;
  const packed = `${win.symbol},${win.win},${win.meta?.lineIndex},${rows}`;
  return same(expandWin(packed), win) ? packed : win;
}

function packSwitchedSymbol(s) {
  if (!s || !codable(s.symbol)) return s;
  const packed = `${s.reel},${s.row},${s.symbol}`;
  return same(expandSwitchedSymbol(packed), s) ? packed : s;
}

function packEvent(event) {
  const out = { ...event };
  if (Array.isArray(event.board)) out.board = event.board.map(packReel);
  if (
    event.type === "reveal" &&
    Array.isArray(event.board) &&
    Array.isArray(event.anticipation) &&
    event.anticipation.length === event.board.length &&
    event.anticipation.every((a) => a === 0)
  ) {
    out.anticipation = 0;
  }
  if (event.type === "winInfo" && Array.isArray(event.wins)) out.wins = event.wins.map(packWin);
  if (event.type === "switchingSymbols" && Array.isArray(event.switchedSymbols)) {
    out.switchedSymbols = event.switchedSymbols.map(packSwitchedSymbol);
  }
  if (same(expandEvent(out), event)) return out;
  // Sent as it is, which is only right if expanding leaves it as it is (it does for every event the
  // engine sends: its cells, wins and switched symbols are objects, its anticipation an array).
  return same(expandEvent(event), event) ? event : null;
}

/**
 * A round's `resp` in the compact form, `events_format` last so that expanding restores the key order;
 * or `resp` itself, untouched, if any of its events couldn't be sent so that it expands back exactly.
 */
function compactRoundResp(resp) {
  const events = resp.events.map(packEvent);
  if (events.includes(null)) return resp;
  return { ...resp, events, events_format: COMPACT_FORMAT };
}

const bodyBytes = (result) => Buffer.byteLength(JSON.stringify(result)) + ENVELOPE_BYTES;

/**
 * The play result to send: as it is when its response fits comfortably, else with its `resp` compacted.
 * Logs the sizes when it compacts, and warns if even the compact form is over the runner's limit.
 */
function compactIfTooBig(result) {
  const standard = bodyBytes(result);
  if (standard <= COMPACT_ABOVE_BYTES || !Array.isArray(result?.resp?.events)) return result;

  const resp = compactRoundResp(result.resp);
  if (resp === result.resp) {
    console.warn(`[play] resp of ${standard} bytes left in the standard format: an event can't be packed exactly`);
    return result;
  }
  const compacted = { ...result, resp };
  const compact = bodyBytes(compacted);
  console.log(`[play] compact resp (${COMPACT_FORMAT}): ${standard} -> ${compact} bytes`);
  if (compact > RESPONSE_LIMIT_BYTES) {
    console.warn(`[play] compact resp is still over the runner's ${RESPONSE_LIMIT_BYTES}-byte limit: ${compact} bytes`);
  }
  return compacted;
}

module.exports = {
  COMPACT_FORMAT,
  COMPACT_ABOVE_BYTES,
  RESPONSE_LIMIT_BYTES,
  compactIfTooBig,
  compactRoundResp,
  packEvent,
  expandCell,
  expandReel,
  expandWin,
  expandSwitchedSymbol,
  expandEvent,
  expandRoundResp,
  expandCompactRounds,
};
