#!/usr/bin/env node
// Writes publish/frontend/mock/max-win-compact.json: a `replay` result for the frontend's mock API
// (`npm run dev:mock`, then `?round_id=max-win-compact`), holding the "Free Spins - Max Win during
// Switch Spins" preset's round exactly as the backend sends it: compact, being over 80 KB in the
// standard format. The frontend patch puts it at mock/replays/max-win-compact.json. Rerun after any
// change to the compact format (project/backend/src/compactEvents.js).
//
// usage: node devtools/makeCompactReplayFixture.js
process.env.ENABLE_GOD_MODE = "1";

const fs = require("fs");
const path = require("path");
const { handlePlay } = require("../project/backend/src/playHandler");
const { COMPACT_FORMAT, expandRoundResp } = require("../project/backend/src/compactEvents");
const { presets } = require("../presets/genecist-presets.json");

const PRESET = "Free Spins - Max Win during Switch Spins";
const OUT = path.join(__dirname, "../publish/frontend/mock/max-win-compact.json");
const BET = 100; // 1.00 USD
const ROUND_ID = "00000000-0000-4000-8000-00000000c0de";

(async () => {
  const preset = presets.find((p) => p.name === PRESET);
  const req = { bet: BET, bet_type: "bet" };
  const config = { rtp: 96, purchased_features: [] };
  const log = console.log;
  console.log = () => {}; // handlePlay logs every call
  let open;
  let settle;
  try {
    open = await handlePlay({ round: {}, game: {}, req, config, god_data: { random: preset.data[0].random } });
    settle = await handlePlay({ round: open.round, game: open.game, req, config, god_data: {} });
  } finally {
    console.log = log;
  }
  if (open.resp.events_format !== COMPACT_FORMAT) throw new Error(`${PRESET}: expected a compact round`);

  // Shaped like the frontend's own mock/replays/basegame.json: what the runner's `replay` answers.
  const fixture = {
    balance: 1000000 - BET + open.resp.totalWin,
    currency: "USD",
    currency_attributes: { code: "USD", symbol: "$", subunits: 100, exponent: 2 },
    locale: "en",
    steps: [
      { final: open.final, resp: open.resp, req, round: ROUND_ID, step: "0" },
      { final: settle.final, resp: settle.resp, req, round: ROUND_ID, step: "1" },
    ],
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(fixture) + "\n");

  const standard = JSON.stringify(expandRoundResp(open.resp)).length;
  log(`${PRESET}: win ${open.resp.totalWin} on a bet of ${BET}`);
  log(`resp ${standard} bytes standard -> ${JSON.stringify(open.resp).length} compact`);
  log(`-> ${OUT}`);
})();
