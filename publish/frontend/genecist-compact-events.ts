/**
 * Genecist compact rounds → the standard round format.
 *
 * BGaming's runner refuses any backend response over 102,400 bytes, and a long free-spin round (a Max
 * Win, many retriggers) runs past that in the standard event format. So when a `play` response would
 * be over 80 KB, the Genecist backend (1.1.2 and later) sends its round in a compact form instead,
 * marked `events_format: "genecist-compact-1"` on its `resp`. About 97% of rounds still come in the
 * standard format.
 *
 * This file turns a compact round back into exactly the standard format, so nothing past the API
 * client changes: `BgamingApiClient.rpc()` passes every JSON-RPC result through
 * {@link expandCompactRounds} before anything reads it. That covers `play` (`resp`), `init` with a round
 * still open (`state.resp`) and `replay` (`steps[].resp`). A result with no compact round in it comes
 * back as it went in.
 *
 * What is packed — every other field and event is sent as it is:
 *
 * - `board`: a reel is one string, its cells separated by commas: `"L5,L5,S,L5,L5"`. A cell's name
 *   alone is `{ name }`, except `W` = `{ name: "W", wild: true }`, `S` = `{ name: "S", scatter: true }`
 *   and `SW` = `{ name: "SW", switch: true }`; `=W` is a `{ name: "W" }` with no flag. A reel holding any
 *   other cell is sent as an array, its plain cells as such strings and the others as objects.
 * - `reveal.anticipation`: `0` when it is all zeros, one per reel.
 * - `winInfo.wins`: a line win is `"symbol,win,lineIndex,rows"`, `rows` holding one digit per reel the
 *   win covers, from reel 0: `"H5,2000,1,000000"` is a 6-of-a-kind on row 0 of reels 0 to 5. It stands
 *   for `{ symbol, kind: <digits>, win, positions: [{ reel, row } per digit], meta: { lineIndex,
 *   multiplier: 1, winWithoutMult: win, globalMult: 1, lineMultiplier: 1 } }`. Any other win is sent as
 *   the object itself.
 * - `switchingSymbols.switchedSymbols`: `"reel,row,symbol"` for `{ reel, row, symbol }`.
 *
 * The backend packs a value only when unpacking it here gives back the very same value, and its tests
 * run this very file against every kind of round, so a compact round expands to exactly the round the
 * standard format would have carried.
 *
 * Owned by the Genecist backend: kept in genecist-math, publish/frontend/genecist-compact-events.ts,
 * and changed only together with the backend's encoder (project/backend/src/compactEvents.js). Copy it
 * into the frontend unchanged.
 */

export const COMPACT_FORMAT = 'genecist-compact-1';

type Cell = { name: string; [flag: string]: unknown };
type Position = { reel: number; row: number };
type LineWin = {
  symbol: string;
  kind: number;
  win: number;
  positions: Position[];
  meta: { lineIndex: number; multiplier: number; winWithoutMult: number; globalMult: number; lineMultiplier: number };
};
type SwitchedSymbol = { reel: number; row: number; symbol: string };
type GameEvent = { type: string; [field: string]: unknown };

/** The cells a bare code stands for, other than a plain `{ name }`. */
const FLAGGED: Record<string, Cell> = {
  W: { name: 'W', wild: true },
  S: { name: 'S', scatter: true },
  SW: { name: 'SW', switch: true },
};

export function expandCell(cell: string | Cell): Cell {
  if (typeof cell !== 'string') return cell;
  if (cell.startsWith('=')) return { name: cell.slice(1) };
  return FLAGGED[cell] ? { ...FLAGGED[cell] } : { name: cell };
}

export function expandReel(reel: string | (string | Cell)[]): Cell[] {
  return (typeof reel === 'string' ? reel.split(',') : reel).map(expandCell);
}

export function expandWin(win: string | LineWin): LineWin {
  if (typeof win !== 'string') return win;
  const [symbol, amount, lineIndex, rows] = win.split(',');
  return {
    symbol,
    kind: rows.length,
    win: Number(amount),
    positions: Array.from(rows, (row, reel) => ({ reel, row: Number(row) })),
    meta: {
      lineIndex: Number(lineIndex),
      multiplier: 1,
      winWithoutMult: Number(amount),
      globalMult: 1,
      lineMultiplier: 1,
    },
  };
}

export function expandSwitchedSymbol(s: string | SwitchedSymbol): SwitchedSymbol {
  if (typeof s !== 'string') return s;
  const [reel, row, symbol] = s.split(',');
  return { reel: Number(reel), row: Number(row), symbol };
}

export function expandEvent(event: GameEvent): GameEvent {
  const out: GameEvent = { ...event };
  if (Array.isArray(event.board)) out.board = event.board.map(expandReel);
  if (event.type === 'reveal' && Array.isArray(event.board) && event.anticipation === 0) {
    out.anticipation = event.board.map(() => 0);
  }
  if (event.type === 'winInfo' && Array.isArray(event.wins)) out.wins = event.wins.map(expandWin);
  if (event.type === 'switchingSymbols' && Array.isArray(event.switchedSymbols)) {
    out.switchedSymbols = event.switchedSymbols.map(expandSwitchedSymbol);
  }
  return out;
}

/** A round's `resp` in the standard format; a `resp` that isn't compact is returned as it is. */
export function expandRoundResp<R>(resp: R): R {
  const r = resp as { events?: GameEvent[]; events_format?: string } | null | undefined;
  if (!r || r.events_format !== COMPACT_FORMAT || !Array.isArray(r.events)) return resp;
  const { events_format: _format, ...rest } = r;
  return { ...rest, events: r.events.map(expandEvent) } as R;
}

/**
 * A JSON-RPC result with every round in it in the standard format: `resp` (`play`), `state.resp` (`init`
 * with a round still open) and each `steps[].resp` (`replay`). A result with no compact round in it is
 * returned as the very same object.
 */
export function expandCompactRounds<T>(result: T): T {
  if (!result || typeof result !== 'object') return result;
  const r = result as { resp?: unknown; state?: { resp?: unknown } | null; steps?: unknown };
  let out: Record<string, unknown> = r;

  const resp = expandRoundResp(r.resp);
  if (resp !== r.resp) out = { ...out, resp };

  if (r.state && typeof r.state === 'object') {
    const stateResp = expandRoundResp(r.state.resp);
    if (stateResp !== r.state.resp) out = { ...out, state: { ...r.state, resp: stateResp } };
  }

  if (Array.isArray(r.steps)) {
    const steps = r.steps.map((s) => {
      if (!s || typeof s !== 'object') return s;
      const stepResp = expandRoundResp((s as { resp?: unknown }).resp);
      return stepResp === (s as { resp?: unknown }).resp ? s : { ...s, resp: stepResp };
    });
    if (steps.some((s, i) => s !== (r.steps as unknown[])[i])) out = { ...out, steps };
  }

  return out as T;
}
