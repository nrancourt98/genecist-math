// Contract test for publish/request-schema/genecist-play-req.schema.json, the JSON Schema of
// the `req` object the frontend sends in `play`. BGaming loads it into their runner
// (config.yml `game.request_schema`), which answers any `req` it rejects with error 51100
// before our backend sees it. So the schema must accept every request the game really
// sends and refuse everything else.
//
// The validator below implements the keyword subset runner_cli's own validator checks
// (DevRunner.RequestSchema in runner_cli 214b0d9e: type, properties, required,
// additionalProperties, const, enum, minimum/maximum, oneOf/anyOf). It casts `bet` to an
// integer first, as the runner does.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { resolveBetMode } = require("../../project/backend/src/playHandler");

const SCHEMA = require(path.join(__dirname, "../../publish/request-schema/genecist-play-req.schema.json"));
const ALL_BGAMING_KEYS = ["bonus_buy", "bonus_chance", "freespin_buy", "high_freespin_buy", "freespin_chance", "freespin_and_bonus_chance"];

function typeOk(value, type) {
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) =>
    (t === "object" && value !== null && typeof value === "object" && !Array.isArray(value)) ||
    (t === "array" && Array.isArray(value)) ||
    (t === "string" && typeof value === "string") ||
    (t === "integer" && Number.isInteger(value)) ||
    (t === "number" && typeof value === "number") ||
    (t === "boolean" && typeof value === "boolean") ||
    (t === "null" && value === null));
}

function valid(schema, value) {
  if (schema.oneOf) return schema.oneOf.filter((s) => valid(s, value)).length === 1;
  if (schema.anyOf) return schema.anyOf.some((s) => valid(s, value));
  if (schema.type && !typeOk(value, schema.type)) return false;
  if ("const" in schema && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.minimum !== undefined && value < schema.minimum) return false;
  if (schema.maximum !== undefined && value > schema.maximum) return false;
  if (typeof value === "string" && schema.maxLength !== undefined && value.length > schema.maxLength) return false;
  if (schema.properties || schema.required || schema.additionalProperties === false) {
    const props = schema.properties || {};
    if ((schema.required || []).some((k) => !(k in value))) return false;
    if (schema.additionalProperties === false && Object.keys(value).some((k) => !(k in props))) return false;
    if (Object.entries(value).some(([k, v]) => props[k] && !valid(props[k], v))) return false;
  }
  return true;
}

// The runner casts req.bet to an integer before validating (BGaming Technical Documentation, "play").
const runnerValidates = (req) => valid(SCHEMA, typeof req.bet === "string" && /^\d+$/.test(req.bet) ? { ...req, bet: Number(req.bet) } : req);
const matchingVariants = (req) => SCHEMA.oneOf.filter((v) => valid(v, req)).map((v) => v.title);

// Every object schema in the tree, with its path.
function objectSchemas(schema, at = "$") {
  const found = schema.type === "object" ? [[at, schema]] : [];
  (schema.oneOf || []).forEach((s, i) => found.push(...objectSchemas(s, `${at}.oneOf[${i}]`)));
  (schema.anyOf || []).forEach((s, i) => found.push(...objectSchemas(s, `${at}.anyOf[${i}]`)));
  Object.entries(schema.properties || {}).forEach(([k, s]) => found.push(...objectSchemas(s, `${at}.${k}`)));
  if (schema.items) found.push(...objectSchemas(schema.items, `${at}[]`));
  return found;
}

function leafSchemas(schema, at = "$") {
  const found = [];
  for (const [k, s] of Object.entries(schema.properties || {})) found.push([`${at}.${k}`, s], ...leafSchemas(s, `${at}.${k}`));
  (schema.oneOf || []).forEach((s, i) => found.push(...leafSchemas(s, `${at}.oneOf[${i}]`)));
  if (schema.items) found.push([`${at}[]`, schema.items], ...leafSchemas(schema.items, `${at}[]`));
  return found;
}

test("schema: draft-07, root holds only $schema, title and oneOf (runner_cli's format)", () => {
  assert.equal(SCHEMA.$schema, "http://json-schema.org/draft-07/schema#");
  assert.deepEqual(Object.keys(SCHEMA).sort(), ["$schema", "oneOf", "title"]);
  assert.ok(SCHEMA.oneOf.length > 1);
});

test("schema: every object is closed (additionalProperties: false), described, and lists what it requires", () => {
  for (const [at, s] of objectSchemas(SCHEMA)) {
    assert.equal(s.additionalProperties, false, `${at}: additionalProperties must be false`);
    assert.ok(s.description, `${at}: needs a description`);
    assert.ok(Array.isArray(s.required) && s.required.length > 0, `${at}: needs required`);
    for (const k of s.required) assert.ok(s.properties[k], `${at}: required ${k} isn't declared`);
  }
});

test("schema: every field is described and sized (maxLength on strings, maxItems on arrays, bounds on numbers)", () => {
  for (const [at, s] of leafSchemas(SCHEMA)) {
    assert.ok(s.description, `${at}: needs a description`);
    assert.ok(s.type, `${at}: needs a type`);
    if (s.type === "string") {
      assert.ok(Number.isInteger(s.maxLength), `${at}: needs maxLength`);
      for (const v of s.enum || []) assert.ok(v.length <= s.maxLength, `${at}: enum value ${v} is longer than maxLength`);
    }
    if (s.type === "array") assert.ok(Number.isInteger(s.maxItems), `${at}: needs maxItems`);
    if (s.type === "integer" || s.type === "number") {
      assert.ok(s.minimum !== undefined && s.maximum !== undefined, `${at}: needs minimum and maximum`);
    }
  }
});

test("schema: oneOf variants are mutually exclusive (each real request matches exactly one)", () => {
  const requests = [
    { bet: 100, bet_type: "bet" },
    { bet: 100, bet_type: "freebet" },
    ...ALL_BGAMING_KEYS.filter((k) => runnerValidates({ bet: 100, bet_type: "bet", purchased_feature: k }))
      .map((k) => ({ bet: 100, bet_type: "bet", purchased_feature: k })),
  ];
  for (const req of requests) assert.equal(matchingVariants(req).length, 1, `${JSON.stringify(req)} matches ${matchingVariants(req)}`);
});

test("accepts every request the frontend sends (docs/frontend contract)", () => {
  const sent = [
    [{ bet: 100, bet_type: "bet" }, "Spin"],                                          // regular spin, and the settle call
    [{ bet: 20, bet_type: "freebet" }, "Spin"],                                       // free bet spin
    [{ bet: 100, bet_type: "bet", purchased_feature: "bonus_buy" }, "BonusBuy"],      // Regular Bonus buy
    [{ bet: 100, bet_type: "bet", purchased_feature: "high_freespin_buy" }, "BonusBuy"], // Super Bonus buy
    [{ bet: 100, bet_type: "bet", purchased_feature: "freespin_chance" }, "ChanceSpin"], // Mutation Spins
    [{ bet: 100, bet_type: "bet", purchased_feature: "bonus_chance" }, "ChanceSpin"],    // Ante Bet
    [{ bet: "100", bet_type: "bet" }, "Spin"],                                        // the runner casts bet first
  ];
  for (const [req, variant] of sent) {
    assert.ok(runnerValidates(req), `should accept ${JSON.stringify(req)}`);
    if (typeof req.bet === "number") assert.deepEqual(matchingVariants(req), [variant]);
  }
});

test("refuses malformed or unexpected requests", () => {
  const refused = {
    "ante as bet_mode (frontend 1.0.5)": { bet: 100, bet_type: "bet", bet_mode: "bonus_chance" },
    "legacy bet_mode baseplus":          { bet: 100, bet_type: "bet", bet_mode: "baseplus" },
    "undeclared field":                  { bet: 100, bet_type: "bet", extra: "x" },
    "legacy feature name":               { bet: 100, bet_type: "bet", purchased_feature: "buy_bonus" },
    "BGaming key Genecist lacks":        { bet: 100, bet_type: "bet", purchased_feature: "freespin_buy" },
    "other BGaming key Genecist lacks":  { bet: 100, bet_type: "bet", purchased_feature: "freespin_and_bonus_chance" },
    "empty purchased_feature":           { bet: 100, bet_type: "bet", purchased_feature: "" },
    "null purchased_feature":            { bet: 100, bet_type: "bet", purchased_feature: null },
    // A paid feature can't be combined with a casino free bet (BGaming's engine rejects it); free
    // bets play regular spins only. Frontend 1.0.6 never sends these: starting free bets switches
    // the chance mode off and hides the buy and ante controls.
    "Regular Bonus buy on a free bet":   { bet: 100, bet_type: "freebet", purchased_feature: "bonus_buy" },
    "Super Bonus buy on a free bet":     { bet: 100, bet_type: "freebet", purchased_feature: "high_freespin_buy" },
    "Mutation Spins on a free bet":      { bet: 100, bet_type: "freebet", purchased_feature: "freespin_chance" },
    "Ante Bet on a free bet":            { bet: 100, bet_type: "freebet", purchased_feature: "bonus_chance" },
    "unknown bet_type":                  { bet: 100, bet_type: "bonus" },
    "missing bet_type":                  { bet: 100 },
    "missing bet":                       { bet_type: "bet" },
    "zero bet":                          { bet: 0, bet_type: "bet" },
    "negative bet":                      { bet: -100, bet_type: "bet" },
    "fractional bet":                    { bet: 100.5, bet_type: "bet" },
    "bet as an object":                  { bet: { value: 100 }, bet_type: "bet" },
    "bet past the safe integer range":   { bet: 2 ** 53, bet_type: "bet" },
    "nested object smuggled in":         { bet: 100, bet_type: "bet", round: { awaiting_confirm: true } },
    "empty req":                         {},
  };
  for (const [name, req] of Object.entries(refused)) assert.equal(runnerValidates(req), false, `${name}: should be refused`);
});

test("schema and backend agree on the feature keys", () => {
  const schemaKeys = SCHEMA.oneOf.flatMap((v) => v.properties.purchased_feature?.enum || []);
  for (const key of ALL_BGAMING_KEYS) {
    const backendAccepts = (() => { try { resolveBetMode({ purchased_feature: key }, ALL_BGAMING_KEYS); return true; } catch { return false; } })();
    assert.equal(schemaKeys.includes(key), backendAccepts, `${key}: schema ${schemaKeys.includes(key) ? "accepts" : "refuses"} it, backend ${backendAccepts ? "accepts" : "refuses"} it`);
  }
  // Buys open a bonus round; chance modes are paid spins.
  const variantFor = (key) => matchingVariants({ bet: 100, bet_type: "bet", purchased_feature: key })[0];
  for (const key of schemaKeys) {
    const mode = resolveBetMode({ purchased_feature: key }, ALL_BGAMING_KEYS);
    assert.equal(variantFor(key), ["bonus", "super"].includes(mode) ? "BonusBuy" : "ChanceSpin", `${key} -> ${mode}`);
  }
  assert.equal(resolveBetMode({ bet: 100, bet_type: "bet" }, ALL_BGAMING_KEYS), "base");
});
