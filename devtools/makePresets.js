#!/usr/bin/env node
// Builds Genecist's god-mode cheat presets for BGaming's admin panel (bulk import on their
// presets page; an import replaces all of the game's presets).
//
// Each preset is `{"name": ..., "data": [{"random": [u32, ...]}]}`: one god_data entry,
// used by the round's first play call (a free-spin round's settle call ignores god data).
// The list of scenarios is devtools/presets/catalog.js; the search is devtools/presets/search.js.
//
// Every preset is checked under both RTP profiles, then replayed through the backend's own
// play handler with ENABLE_GOD_MODE=1: the events must match the search's exactly, a spin
// without free spins must settle in that one call, and a free-spin round's settle call
// must close it.
//
// Usage: node devtools/makePresets.js [--out presets/genecist-presets.json]
//                                     [--report presets/genecist-presets.md]
//                                     [--seed 1] [--only <regex>] [--list]

process.env.ENABLE_GOD_MODE = "1";

const fs = require("fs");
const path = require("path");
const { handlePlay } = require("../project/backend/src/playHandler");
const { expandRoundResp } = require("../project/backend/src/compactEvents");
const { PROFILES, BET, initSearch, buildRound } = require("./presets/search");
const { catalog, NOT_APPLICABLE } = require("./presets/catalog");

const args = parseArgs(process.argv.slice(2));
const ROOT = path.join(__dirname, "..");
const OUT = path.resolve(args.out || path.join(ROOT, "presets", "genecist-presets.json"));
const REPORT = path.resolve(args.report || path.join(ROOT, "presets", "genecist-presets.md"));
const SEED = Number(args.seed || 1);

async function main() {
  let scenarios = catalog();
  if (args.only) scenarios = scenarios.filter((s) => new RegExp(args.only, "i").test(s.name));
  if (args.list) {
    scenarios.forEach((s) => console.log(s.name));
    console.log(`\n${scenarios.length} presets`);
    return;
  }

  initSearch(SEED);
  const built = [];
  const missing = [];
  const started = Date.now();

  for (const scenario of scenarios) {
    const t0 = Date.now();
    const round = buildRound(scenario);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (!round) {
      missing.push(scenario.name);
      console.log(`MISSING  ${scenario.name}  (${secs}s)`);
      continue;
    }
    await verifyThroughBackend(scenario, round);
    built.push({ scenario, round });
    console.log(`OK  ${scenario.name}  (${round.values.length} numbers, ${secs}s)\n      ${describeAll(round.summaries, scenario)}`);
  }

  const presets = built.map(({ scenario, round }) => ({ name: scenario.name, data: [{ random: round.values }] }));
  // Pretty-printed, but each number list on one line so a preset is easy to copy.
  const json = JSON.stringify({ game_code: "Genecist", presets }, null, 2)
    .replace(/\[\s+(\d[\d,\s]*?)\s+\]/g, (_, nums) => `[${nums.split(/,\s*/).join(", ")}]`);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, json + "\n");
  fs.writeFileSync(REPORT, report(built, missing));

  const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
  console.log(`\n${presets.length} presets (${kb} KB) -> ${OUT}`);
  console.log(`Report -> ${REPORT}`);
  console.log(`${missing.length} missing, ${((Date.now() - started) / 1000).toFixed(0)}s in all`);
  if (missing.length) process.exitCode = 1;
}

// The round's play calls through the backend's handler, god mode on, under every profile:
// one call for a spin without free spins, open + settle for a free-spin round.
async function verifyThroughBackend(scenario, round) {
  const req = { bet: BET, bet_type: "bet", ...(scenario.mode === "baseplus" ? { purchased_feature: "bonus_chance" } : {}) };
  const enabled = ["bonus_chance"];
  for (let k = 0; k < PROFILES.length; k++) {
    const rtp = PROFILES[k];
    const twoCalls = round.events[k].some((e) => e.type === "freeSpinTrigger");
    const log = console.log;
    console.log = () => {}; // handlePlay logs every call
    let open;
    let settle;
    try {
      open = await handlePlay({ round: {}, game: {}, req, config: { rtp, purchased_features: enabled }, god_data: { random: round.values } });
      if (twoCalls) settle = await handlePlay({ round: open.round, game: open.game, req, config: { rtp, purchased_features: enabled }, god_data: {} });
    } finally {
      console.log = log;
    }
    const fail = (why) => { throw new Error(`${scenario.name}: backend replay at rtp ${rtp} ${why}`); };
    // A Max Win round comes compact (over 80 KB in the standard format): compare what the frontend sees.
    open = { ...open, resp: expandRoundResp(open.resp) };
    if (JSON.stringify(open.resp.events) !== JSON.stringify(round.events[k])) fail("gave different events");
    if (open.resp.totalWin !== round.summaries[k].total) fail("gave a different total win");
    if (twoCalls && (open.final !== false || settle.final !== true || settle.resp.events.length !== 0)) fail("didn't open and settle normally");
    if (!twoCalls && (open.final !== true || JSON.stringify(open.round) !== "{}")) fail("didn't settle in one call");
  }
}

// ---------------------------------------------------------------------------------------
// Descriptions

const x = (centi) => `${(centi / 100).toFixed(2).replace(/\.00$/, "")}x`;
const MODE_NAME = { R: "Free Spins", S: "Super Free Spins" };

// Where the marked steps happened, in the words a tester sees on screen, e.g.
// "free spins 2, 5, 8" or "the Switch Spin after free spin 3". At most 3 places.
function where(steps) {
  const places = [];
  const fsNumbers = [];
  for (const i of steps) {
    let place;
    if (i.phase === "freespins" && i.counted) fsNumbers.push(i.fsIndex);
    else if (i.phase === "freespins") place = `the Switch Spin after free spin ${i.fsDone}`;
    else place = i.switchSpinsBefore > 0 ? "a Switch Spin" : "the first spin";
    if (place && !places.includes(place)) places.push(place);
  }
  if (fsNumbers.length) places.unshift(`free spin${fsNumbers.length > 1 ? "s" : ""} ${fsNumbers.join(", ")}`);
  const text = places.slice(0, 3).join(", ");
  const shown = fsNumbers.length > 3 ? text.replace(fsNumbers.join(", "), `${fsNumbers.slice(0, 3).join(", ")} and later`) : text;
  return places.length > 3 ? `${shown} and more` : shown;
}

function describe(s, scenario) {
  const parts = [s.wincap ? "MAX WIN 10,000x" : `round win ${x(s.total)}`];
  const first = s.infos[0];
  if (!s.fs && s.steps === 1) parts.push(first.lines ? `${first.lines} line${first.lines > 1 ? "s" : ""}` : "no winning lines");
  if (first.anticipation && !s.fs) parts.push("anticipation");
  if (s.switchInBase) parts.push("Switch Spins");
  if (s.fs) {
    parts.push(`trigger spin win ${x(s.baseTotal)}`);
    parts.push(`${s.triggerScatters} scatters -> ${s.modes.map((m) => MODE_NAME[m]).join(" -> ")}, ${s.fsSpins} free spins`);
    if (s.retriggers) parts.push(`${s.retriggers} retrigger${s.retriggers > 1 ? "s" : ""}`);
    if (s.switchInFs) parts.push("Switch Spins in the feature");
  }
  if (scenario && scenario.mark) {
    const marked = s.infos.filter((i) => scenario.mark(i));
    if (marked.length) parts.push(`**watch ${where(marked)}**`);
  }
  return parts.join(", ");
}

function describeAll(summaries, scenario) {
  const texts = summaries.map((s) => describe(s, scenario));
  if (texts.every((t) => t === texts[0])) return texts[0];
  return PROFILES.map((p, k) => `${p}%: ${texts[k]}`).join(" | ");
}

function report(built, missing) {
  const lines = [
    "# Genecist cheat presets",
    "",
    "Import `genecist-presets.json` on the presets page. The import replaces every preset already saved for Genecist.",
    "",
    "- **Normal spin.** Use these with the ante off and no feature buy, except the **Chance x2** ones, which need the Ante Bet on (feature key `bonus_chance`). The same numbers give a different round in another mode.",
    "- **Any bet, either RTP.** Each preset gives the same kind of round at 96% and 94%. Wins can differ slightly between the two; where they do, both are listed.",
    "- **Big, Mega and Super Win** are judged on the round's total win: 20x, 35x and 50x the bet.",
    "",
  ];
  let section = null;
  for (const { scenario, round } of built) {
    if (scenario.section !== section) {
      section = scenario.section;
      lines.push(`## ${section}`, "", "| Preset | What happens |", "|---|---|");
    }
    lines.push(`| ${scenario.name.slice(section.length + 3)} | ${describeAll(round.summaries, scenario)} |`);
    const next = built[built.indexOf(built.find((b) => b.scenario === scenario)) + 1];
    if (!next || next.scenario.section !== section) lines.push("");
  }
  lines.push("## Not in Genecist", "", "| From BGaming's list | Why |", "|---|---|");
  for (const [what, why] of NOT_APPLICABLE) lines.push(`| ${what} | ${why} |`);
  if (missing.length) lines.push("", "## Not found this run", "", ...missing.map((m) => `- ${m}`));
  return lines.join("\n") + "\n";
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "");
    if (key === "list") out.list = true;
    else out[key] = argv[++i];
  }
  return out;
}

main().catch((e) => {
  console.error(e.stack || e.message);
  process.exit(1);
});
