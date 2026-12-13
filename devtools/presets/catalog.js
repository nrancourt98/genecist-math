// BGaming's mandatory cheat list, mapped onto Genecist. Each entry becomes one preset.
//
// How BGaming's sections map:
// - MAIN GAME / TRIGGER SPIN / FREE SPINS: a normal spin (ante off, no buy). Free-spin cheats
//   start with a normal spin that triggers the feature.
// - RESPIN: Genecist has no respins; its Switch Spins (extra spins started by the switch
//   symbol) are the closest thing, so that section covers them.
// - CHANCE X2 (+ trigger, free spins): our ante bet ("baseplus", 1.25x). The tester must turn
//   the ante on before using these.
// - BONUS GAME, GAMBLE, cascades, ways: not in Genecist.
//
// Win tiers follow the frontend (slot-config.ts): Big >= 20x, Mega >= 35x, Super >= 50x of
// the bet, judged on the round's total win. Ranges below stay clear of the edges.

const { PAYLINES, rand, pick, pickReels, lineOf, scattersOn, rich, merge, steer, dropRules } = require("./search");

const CAP = 1000000; // 10,000x in centi
const SMALL = 2000; // below Big Win
const TIERS = [
  { name: "Big Win (20x-35x)", min: 2200, max: 3300 },
  { name: "Mega Win (35x-50x)", min: 3700, max: 4800 },
  { name: "Super Win (50x+)", min: 5200, max: 50000 },
];
const inTier = (t, v) => v >= t.min && v <= t.max;
const PAY_SYMBOLS = ["H5", "H4", "H3", "H2", "H1", "L5", "L4", "L3", "L2", "L1"];
const ALL_REELS = [0, 1, 2, 3, 4, 5];
const FIRST_FIVE = [0, 1, 2, 3, 4];

// ---------------------------------------------------------------------------------------
// Step specs

// Later base-game steps (a switch sequence running out): no new drop, no trigger.
const BASE_QUIET = { accept: (i) => !i.trigger && !i.switchDrop };
// A free spin that doesn't change the feature's shape.
const FS_PLAIN = { accept: (i) => !i.retrigger && !i.upgrade && !i.wincap };
// The same, without switch drops, so the spin count stays predictable.
const FS_STEADY = { accept: (i) => FS_PLAIN.accept(i) && !i.switchDrop };

const noScatter = () => scattersOn([]);

// One base spin that ends the round (no switch symbol, no trigger).
function single(pred, extra = {}) {
  return { accept: (i) => i.final && !i.switchDrop && !i.trigger && pred(i), tries: 20000, ...extra };
}

// A base spin that triggers free spins with exactly `n` scatters (and no switch symbol).
function trigger(n, pred = () => true, extra = {}) {
  return {
    accept: (i) => i.trigger && i.triggerScatters === n && !i.switchDrop && pred(i),
    force: steer(() => scattersOn(pickReels(n))),
    tries: 20000,
    ...extra,
  };
}

// Free-spin plan: keep trying for `test` (with FS_PLAIN's limits unless `also` says
// otherwise) until it has happened once, then play on quietly.
function goal(test, { force, tries = 20000, also = FS_PLAIN.accept, after = FS_PLAIN } = {}) {
  return (ctx) => {
    if (ctx.met(test)) return after;
    return { accept: (i) => test(i) && also(i), force, tries, fallback: after };
  };
}

// Max win. Wilds carry no multiplier, so a spin pays at most ~700x (H5s and wilds on all 35
// lines) and 10,000x takes a long Switch Spins flood: a drop forced on every spin, each awarding
// the most spins and new symbols, until all 9 symbols switch to H5 and the round runs into the cap.
const FLOOD = steer(null, (ctx) => dropRules(ctx.state, { spins: "max", symbols: "max" }));
const flood = (accept = () => true) => ({ accept, score: (i) => i.total, force: FLOOD, pool: 5, tries: 200 });
const winsBig = (i) => i.wincap;

const retriggerForce = steer(() => scattersOn(pickReels(3)));
const isRetrigger = (i) => i.retrigger && !i.upgrade && !i.wincap && !i.switchDrop;

// Forces a switch symbol to drop on this spin (at the drop chance for the round's mode).
const forceDrop = steer(null, (ctx) => dropRules(ctx.state));

// Max win landing exactly on the last free spin, in Super Free Spins: they keep switching their
// chosen symbols after a sequence ends, so once all 9 are chosen every spin is an H5 flood
// (~650x). The plan starts the flood at a random free spin and keeps the round under the cap
// until the last one; buildRound retries until the cap lands on it.
function maxWinOnLastSpin() {
  let startAt = 1;
  const noCap = (i) => FS_PLAIN.accept(i);
  return (ctx) => {
    if (ctx.phase === "freespins" && !ctx.met((i) => i.phase === "freespins")) startAt = 2 + rand(5);
    if (ctx.isLastFs) return { accept: winsBig, tries: 300 };
    if (ctx.fsDone >= startAt && ctx.state.switch.symbols.length < 9) {
      return { accept: (i) => noCap(i) && i.switchDrop, force: steer(null, (c) => dropRules(c.state, { symbols: "max" })), tries: 50, fallback: { accept: noCap } };
    }
    return { accept: (i) => noCap(i) && !i.switchDrop, tries: 300 };
  };
}

// Free-spin plan for something that can only happen during a switch sequence (`test`):
// start a sequence if none is running, then look for it.
function duringSwitch(test) {
  return (ctx) => {
    if (ctx.met(test)) return FS_PLAIN;
    if (ctx.switchSpins > 0) return { accept: (i) => test(i) && FS_PLAIN.accept(i), tries: 3000, fallback: FS_PLAIN };
    return { accept: (i) => FS_PLAIN.accept(i) && i.switchDrop, force: forceDrop, tries: 50, fallback: FS_PLAIN };
  };
}

// ---------------------------------------------------------------------------------------

// `mark` picks out the step(s) the preset is about, so the report can say where to look.
function scn(section, name, mode, { first, base = BASE_QUIET, fs = FS_PLAIN, final, attempts, mark }) {
  return {
    name: `${section} - ${name}`,
    section,
    mode,
    attempts,
    final,
    mark,
    plan: (ctx) => {
      const spec = ctx.step === 0 ? first : ctx.phase === "base" ? base : fs;
      return typeof spec === "function" ? spec(ctx) : spec;
    },
  };
}

// Main-game list; also used for Chance x2 with mode "baseplus".
function mainGame(section, mode, { full }) {
  const out = [];
  const add = (name, o) => out.push(scn(section, name, mode, o));

  for (const n of [1, 2, 3]) {
    add(`No Win ${n}`, { first: single((i) => i.win === 0 && i.scatters === 0, { force: steer(noScatter) }) });
  }
  add("Min Win (0.10x)", {
    first: single((i) => i.win === 10 && i.lines === 1, {
      force: steer(() => merge(lineOf(pick(["L1", "L2"]), 3), noScatter())),
    }),
  });

  add("Max Win (in Free Spins)", {
    first: trigger(3),
    fs: flood((i) => !i.upgrade),
    final: (s) => s.wincap && s.modes.join() === "R",
    mark: (i) => i.wincap,
  });
  add("Max Win (in Super Free Spins)", {
    first: trigger(4),
    fs: flood(),
    final: (s) => s.wincap && s.modes.join() === "S",
    mark: (i) => i.wincap,
  });
  if (full) {
    add("Max Win (after upgrade to Super Free Spins)", {
      first: trigger(3),
      fs: (ctx) =>
        ctx.fsMode === "R"
          ? { accept: (i) => i.upgrade && !i.wincap, force: steer(() => scattersOn(pickReels(4))), tries: 5000 }
          : flood(),
      final: (s) => s.wincap && s.modes.join() === "R,S",
      mark: (i) => i.wincap || i.upgrade,
    });
  }

  for (const t of TIERS) {
    add(t.name, {
      first: single((i) => inTier(t, i.win), {
        force: steer(() => merge(noScatter(), rich(["H5", "W"], pick([1, 2, 2])))),
        score: (i) => -i.lines,
        pool: 5,
        tries: 400000,
      }),
    });
  }

  for (const sym of PAY_SYMBOLS) {
    for (const kind of [3, 4, 5, 6]) {
      add(`Symbol Win - ${sym} ${kind} of a kind`, {
        first: single((i) => i.pureWin(sym, kind), {
          force: steer(() => merge(lineOf(sym, kind), noScatter())),
          score: (i) => -i.lines,
          pool: 30,
        }),
      });
    }
  }
  add("Symbol Win - Wild 6 of a kind", {
    first: single((i) => i.wins.some((w) => w.symbol === "W" && w.kind === 6), {
      force: steer(() => merge(lineOf("W", 6), noScatter())),
      score: (i) => -i.lines,
      pool: 10,
    }),
  });

  add("Special Symbol Win - Wild completes a line", {
    first: single((i) => i.wildHelps() && i.win < SMALL, {
      force: steer(() => merge(lineOf(pick(PAY_SYMBOLS), 4, undefined, pick([1, 2])), noScatter())),
      score: (i) => -i.lines,
      pool: 10,
    }),
  });
  add("Special Symbol Win - Switch Spins turn symbols into Wilds", {
    first: { accept: (i) => i.switchDrop && i.switchWild === true && !i.trigger, tries: 50000 },
    final: (s) => !s.fs && s.met((i) => i.switching && i.switchingTo === "W" && i.win > 0),
    mark: (i) => i.switching,
    attempts: 300,
  });
  add("Special Symbol Win - Switch Spins turn symbols into H5", {
    first: { accept: (i) => i.switchDrop && i.switchWild === false && !i.trigger, tries: 50000 },
    final: (s) => !s.fs && s.met((i) => i.switching && i.switchingTo === "H5" && i.win > 0),
    mark: (i) => i.switching,
    attempts: 300,
  });

  if (full) {
    add("Special Symbol No Win - Wild on the reels", {
      first: single((i) => i.win === 0 && i.wildCount >= 1 && i.scatters === 0, { force: steer(noScatter) }),
    });
    add("Special Symbol No Win - 2 Scatters on reels 5 and 6", {
      first: single((i) => i.win === 0 && i.scatters === 2 && !i.anticipation, { force: steer(() => scattersOn([4, 5])) }),
    });
    add("Special Symbol No Win - Switch Spins with no win", {
      first: { accept: (i) => i.switchDrop && !i.trigger && i.win === 0, tries: 50000 },
      base: { accept: (i) => BASE_QUIET.accept(i) && i.win === 0, tries: 5000 },
      final: (s) => !s.fs && s.total === 0,
    });
  }

  add("Win on 1 line", { first: single((i) => i.lines === 1 && i.win < SMALL) });
  add("Win on 2 lines", { first: single((i) => i.lines === 2 && i.win < SMALL) });
  add("Win on 3+ lines", { first: single((i) => i.lines >= 3 && i.win < SMALL) });

  if (full) {
    const antic = (pred, extra = {}) =>
      single((i) => i.anticipation && i.scatters === 2 && pred(i), {
        force: steer(() => scattersOn(pickReels(2, FIRST_FIVE))),
        ...extra,
      });
    add("Anticipation + No Win", { first: antic((i) => i.win === 0) });
    add("Anticipation + Win", { first: antic((i) => i.win > 0 && i.win < SMALL) });
    add("Anticipation + Big Win", {
      first: antic((i) => i.win >= TIERS[0].min, {
        force: steer(() => merge(scattersOn([3, 4]), rich(["H5", "W"], 2, [0, 1, 2]))),
        tries: 400000,
      }),
    });
  }
  return out;
}

function triggerSpin(section, mode, { full }) {
  const out = [];
  const add = (name, o) => out.push(scn(section, name, mode, o));
  if (full) {
    add("3 Scatters - 10 Free Spins", { first: trigger(3) });
    add("4 Scatters - 10 Super Free Spins", { first: trigger(4) });
    add("5 Scatters - 10 Super Free Spins", { first: trigger(5) });
    add("6 Scatters - 10 Super Free Spins", { first: trigger(6) });
  }
  add("Trigger + No Win", { first: trigger(3, (i) => i.win === 0) });
  add("Trigger + Win", { first: trigger(3, (i) => i.win > 0 && i.win < SMALL) });
  if (full) {
    add("Trigger + Big Win on the trigger spin", {
      first: trigger(3, (i) => i.win >= TIERS[0].min, {
        // Main-game windows hold at most 2 H5/wilds on most reels (3+ only on reel 2).
        force: steer(() => merge(scattersOn([3, 4, 5]), rich(["H5", "W"], 2, [0, 1, 2]), rich(["H5", "W"], 1, [3, 4, 5]))),
        tries: 400000,
      }),
    });
  }
  add("Trigger + Wild Win", {
    first: trigger(3, (i) => i.wildHelps() && i.win < SMALL, { tries: 100000 }),
  });
  if (full) {
    add("Trigger at the end of Switch Spins", {
      first: { accept: (i) => i.switchDrop && !i.trigger, tries: 50000 },
      base: (ctx) =>
        ctx.switchSpins === 1
          ? { accept: (i) => i.trigger && i.triggerScatters === 3 && !i.switchDrop, force: steer(() => scattersOn(pickReels(3))), tries: 5000 }
          : BASE_QUIET,
      final: (s) => s.fs && s.switchInBase,
    });
  }
  return out;
}

function freeSpins(section, mode, { full }) {
  const out = [];
  const add = (name, o) => out.push(scn(section, name, mode, { first: trigger(3), ...o }));
  const RETRIGGER = (i) => i.retrigger;
  const MAXWIN = (i) => i.wincap;

  if (full) {
    const sw = (i) => i.switching && i.switchingTo === "H5" && i.win > 0;
    add("Switch Spins turn symbols into H5", { fs: duringSwitch(sw), final: (s) => s.met(sw), mark: sw });
    // In Super Free Spins, symbols chosen by a switch sequence keep switching after it ends.
    const stay = (i) => i.gameMode === "S" && i.switching && i.switchSpinsBefore === 0;
    add("Super Free Spins - switched symbols stay active", {
      first: trigger(4),
      fs: (ctx) => {
        if (ctx.met(stay)) return FS_PLAIN;
        if (!ctx.met((i) => i.phase === "freespins" && i.switchDrop)) {
          return { accept: (i) => FS_PLAIN.accept(i) && i.switchDrop, force: forceDrop, tries: 50, fallback: FS_PLAIN };
        }
        if (ctx.switchSpins > 0) return FS_STEADY;
        return { accept: (i) => stay(i) && FS_PLAIN.accept(i), tries: 3000, fallback: FS_PLAIN };
      },
      final: (s) => s.met(stay),
      mark: stay,
    });
  }

  if (full) {
    const twoS = (i) => i.scatters === 2 && !i.anticipation && i.win === 0;
    add("Special Symbol No Win - 2 Scatters on reels 5 and 6", {
      fs: goal(twoS, { force: steer(() => scattersOn([4, 5])) }),
      final: (s) => s.met(twoS),
      mark: twoS,
    });
  }

  for (const t of TIERS) {
    add(t.name, { fs: FS_PLAIN, final: (s) => inTier(t, s.total), attempts: 20000 });
  }

  const anticForce = steer(() => scattersOn(pickReels(2, FIRST_FIVE)));
  const anticNoWin = (i) => i.anticipation && i.scatters === 2 && i.win === 0;
  const anticWin = (i) => i.anticipation && i.scatters === 2 && i.win > 0;
  if (full) {
    add("Anticipation + No Win", { fs: goal(anticNoWin, { force: anticForce }), final: (s) => s.met(anticNoWin), mark: anticNoWin });
    add("Anticipation + Win", { fs: goal(anticWin, { force: anticForce }), final: (s) => s.met(anticWin), mark: anticWin });
  } else {
    add("Anticipation", { fs: goal(anticWin, { force: anticForce }), final: (s) => s.met(anticWin), mark: anticWin });
  }

  // Retriggers. In regular free spins 3 scatters add 4 spins (4 would upgrade to Super).
  const retriggerAt = (when) => (ctx) =>
    ctx.retriggers === 0 && when(ctx)
      ? { accept: isRetrigger, force: retriggerForce, tries: 5000 }
      : FS_STEADY;
  if (full) {
    add("Retrigger (+4 Free Spins)", {
      fs: retriggerAt((ctx) => ctx.fsDone === 3),
      final: (s) => s.retriggers === 1,
      mark: RETRIGGER,
    });
  } else {
    add("Retrigger on the 1st free spin", { fs: retriggerAt((ctx) => ctx.fsDone === 0), final: (s) => s.retriggers === 1, mark: RETRIGGER });
    add("Retrigger on the 5th free spin", { fs: retriggerAt((ctx) => ctx.fsDone === 4), final: (s) => s.retriggers === 1, mark: RETRIGGER });
  }
  add("Retrigger on the last free spin", {
    fs: retriggerAt((ctx) => ctx.isLastFs),
    final: (s) => s.retriggers === 1 && s.met((i) => i.retrigger && i.isLastFs),
    mark: RETRIGGER,
  });
  add("Several Retriggers - 3 retriggers (no limit in this game)", {
    fs: (ctx) => (ctx.retriggers < 3 && ctx.fsDone % 3 === 1
      ? { accept: isRetrigger, force: retriggerForce, tries: 5000 }
      : FS_STEADY),
    final: (s) => s.retriggers === 3,
    mark: RETRIGGER,
  });
  add("Several Retriggers - 2 retriggers in a row", {
    fs: (ctx) => (ctx.retriggers < 2 && ctx.fsDone >= 2
      ? { accept: (i) => isRetrigger(i) && !i.switchDrop, force: retriggerForce, tries: 5000 }
      : FS_STEADY),
    final: (s) => s.retriggers === 2,
    mark: RETRIGGER,
  });

  if (full) {
    add("All Free Spins without a win", {
      first: trigger(3, (i) => i.win === 0),
      fs: { accept: (i) => FS_STEADY.accept(i) && i.win === 0, tries: 5000 },
      final: (s) => s.total === 0,
    });
  }

  add("Max Win on the last free spin (Super Free Spins)", {
    first: trigger(4),
    fs: maxWinOnLastSpin(),
    final: (s) => s.met((i) => i.wincap && i.isLastFs),
    mark: MAXWIN,
    attempts: 400,
  });
  add("Max Win before the last free spin", {
    fs: (ctx) => (ctx.fsDone >= 2 ? flood((i) => !i.upgrade) : FS_STEADY),
    final: (s) => s.met((i) => i.wincap && !i.isLastFs),
    mark: MAXWIN,
  });
  if (full) {
    add("Max Win during Switch Spins", {
      fs: (ctx) => {
        if (ctx.switchSpins > 0) return flood((i) => !i.upgrade);
        return { accept: (i) => FS_PLAIN.accept(i) && i.switchDrop, force: forceDrop, tries: 200, fallback: FS_STEADY };
      },
      final: (s) => s.met((i) => i.wincap && i.switchSpinsBefore > 0),
      mark: MAXWIN,
    });
    add("Upgrade to Super Free Spins (4 scatters)", {
      fs: (ctx) =>
        ctx.upgrades === 0 && ctx.fsDone === 2
          ? { accept: (i) => i.upgrade && !i.wincap, force: steer(() => scattersOn(pickReels(4))), tries: 5000 }
          : FS_STEADY,
      final: (s) => s.upgrades === 1,
      mark: (i) => i.upgrade,
    });
  }
  return out;
}

// Genecist's Switch Spins, in place of BGaming's RESPIN section.
function switchSpins(section) {
  const out = [];
  const add = (name, o) => out.push(scn(section, name, "base", o));
  const drop = (pred = () => true) => ({ accept: (i) => i.switchDrop && !i.trigger && pred(i), tries: 50000 });

  add("Min Win", { first: drop(), final: (s) => !s.fs && s.total > 0 && s.total <= 30, attempts: 3000 });
  for (const t of TIERS) {
    add(t.name, { first: drop(), final: (s) => !s.fs && inTier(t, s.total), attempts: 30000 });
  }
  // Another switch symbol landing during the sequence adds spins (1 in 4000 per spin in
  // the base game, so it's forced here).
  const extra = (label, when) =>
    add(`Extra Switch Spins added on the ${label} switch spin`, {
      first: drop((i) => i.switchTotal >= 3),
      base: (ctx) =>
        when(ctx) && !ctx.met((i) => i.switchDrop && i.switchSpinsBefore > 0)
          ? { accept: (i) => i.switchDrop && !i.trigger, force: steer(null, [{ n: 4000, i: 0 }]), tries: 200 }
          : BASE_QUIET,
      final: (s) => !s.fs && s.met((i) => i.switchDrop && i.switchSpinsBefore > 0),
      mark: (i) => i.switchDrop && i.switchSpinsBefore > 0,
    });
  extra("first", (ctx) => ctx.switchSpinNo === 1);
  extra("middle", (ctx) => ctx.switchSpinNo === 2 && ctx.switchSeqLen >= 3);
  extra("last", (ctx) => ctx.switchSpins === 1);
  return out;
}

function specificCases(section) {
  const out = [];
  const add = (name, o) => out.push(scn(section, name, "base", { first: trigger(3), ...o }));

  const both = (i) => i.retrigger && i.switchDrop;
  add("Retrigger and Switch Spins on the same free spin", {
    fs: goal(both, { force: steer(() => scattersOn(pickReels(3)), (ctx) => dropRules(ctx.state)), also: (i) => !i.upgrade && !i.wincap }),
    final: (s) => s.met(both),
    mark: both,
  });
  add("Upgrade to Super during Switch Spins", {
    fs: (ctx) => {
      if (ctx.upgrades > 0) return FS_PLAIN;
      if (ctx.switchSpins > 0) {
        return { accept: (i) => i.upgrade && !i.wincap, force: steer(() => scattersOn(pickReels(4))), tries: 5000, fallback: FS_PLAIN };
      }
      return { accept: (i) => FS_PLAIN.accept(i) && i.switchDrop, force: forceDrop, tries: 200, fallback: FS_PLAIN };
    },
    final: (s) => s.met((i) => i.upgrade && i.switchSpinsBefore > 0),
    mark: (i) => i.upgrade,
  });
  return out;
}

function catalog() {
  return [
    ...mainGame("Main Game", "base", { full: true }),
    ...triggerSpin("Trigger Spin", "base", { full: true }),
    ...freeSpins("Free Spins", "base", { full: true }),
    ...switchSpins("Switch Spins"),
    ...mainGame("Chance x2", "baseplus", { full: false }),
    ...triggerSpin("Chance x2 Trigger Spin", "baseplus", { full: false }),
    ...freeSpins("Chance x2 Free Spins", "baseplus", { full: false }),
    ...specificCases("Specific Cases"),
  ];
}

// What BGaming's list asks for that Genecist doesn't have, for the report.
const NOT_APPLICABLE = [
  ["Main Game - Max Win without a feature", "The main game alone can't reach 10,000x, so the Max Win cheats reach it in Free Spins started by a normal spin."],
  ["Main Game - other line directions", "Lines pay left to right only."],
  ["Cascades, ways", "Genecist is a 35-line game without cascades."],
  ["Trigger + Max Win", "A trigger spin can't reach 10,000x, and in free spins Max Win ends the round before a retrigger is checked."],
  ["Number of free spins", "Always 10 (3 scatters: regular, 4 or more: Super); a retrigger adds 4. Covered by the 3/4/5/6 scatter triggers."],
  ["Several retriggers - maximum", "There is no retrigger limit; the cheat uses 3."],
  ["Respin section", "No respins; covered by Switch Spins instead. Full grid and Max Win in a respin don't exist."],
  ["Bonus Game, Gamble", "Not in Genecist."],
  ["Free Spins - Switch Spins into Wilds", "In free spins, Switch Spins always turn symbols into H5; turning into Wilds only happens in the main game."],
];

module.exports = { catalog, NOT_APPLICABLE, PAYLINES };
