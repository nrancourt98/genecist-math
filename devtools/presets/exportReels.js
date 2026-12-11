#!/usr/bin/env node
// Writes the main-game reel strips as CSV (one per RTP profile), for building grid cheats
// by hand - see presets/god-data-guide.md. Row n of the CSV is reel stop n: a reel stopped
// at n shows rows n..n+4 (wrapping after the last row).
//
// Usage: node devtools/presets/exportReels.js [outDir]

const fs = require("fs");
const path = require("path");
const { getReel } = require("../../project/engine/config/reels");
const { RTP_PROFILES, getRtpProfile, profileReelName } = require("../../project/engine/config/rtpProfiles");

const outDir = path.resolve(process.argv[2] || path.join(__dirname, "..", "..", "presets"));
fs.mkdirSync(outDir, { recursive: true });

for (const profile of Object.keys(RTP_PROFILES)) {
  const strip = getReel(profileReelName(getRtpProfile(profile), "BR0"));
  const rows = ["stop,reel1,reel2,reel3,reel4,reel5,reel6", ...strip.map((row, stop) => [stop, ...row].join(","))];
  const file = path.join(outDir, `genecist-main-game-reels-${profile}.csv`);
  fs.writeFileSync(file, rows.join("\n") + "\n");
  console.log(`${file} (${strip.length} stops)`);
}
