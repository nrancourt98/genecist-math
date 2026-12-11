// The game function's `init` method. BGaming's runner calls it on every frontend `init` (and
// `replay`) when the game's runner config has `proxy_init: true`, with the session's `game`,
// `round` and `config`, and hands what it returns to the frontend as the `resp` field of its
// answer (Technical Documentation, "init method"). BGaming enables proxy_init per game on
// request; it's off by default, and then this is never called.
//
// Genecist keeps no session-level state, so all it returns is the math version: this backend's
// package.json version, which is also its image tag. The frontend logs it next to its own, so
// QA can tie a report to the math build as well as the frontend build.

const { version } = require("../package.json");

async function handleInit() {
  return { math_version: version };
}

module.exports = { handleInit };
