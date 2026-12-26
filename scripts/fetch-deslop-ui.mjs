#!/usr/bin/env node
/**
 * Put the deslop-ui skill where Claude Code finds it (D238).
 *
 * It is https://github.com/gwevans/skills, which has no licence, so a copy can't
 * be committed to this public repository. Each checkout fetches its own, the way
 * its author says to install it, and .gitignore keeps it out of commits.
 *
 * One commit and its checksum are pinned, because the words are instructions an
 * agent follows: a change upstream reaches nobody until somebody has read it here.
 * To take a newer one, read all of it, then change both constants.
 *
 * It runs when a session starts (.claude/settings.json) and by hand.
 *
 * Usage: node scripts/fetch-deslop-ui.mjs
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMIT = "bccaa78faec6bbc4ea8eb2b726323bed6b570739";
const SHA256 = "f09a762aaf2503b61f4acfa143766e0eb95ccaf54bbb3162bc053a6526d67e89";
const SOURCE = `https://raw.githubusercontent.com/gwevans/skills/${COMMIT}/skills/deslop-ui/SKILL.md`;

const folder = join(import.meta.dirname, "..", ".claude", "skills", "deslop-ui");
const file = join(folder, "SKILL.md");
const isPinned = (bytes) => createHash("sha256").update(bytes).digest("hex") === SHA256;

if (existsSync(file) && isPinned(readFileSync(file))) process.exit(0);

let bytes;
try {
  // curl and not fetch: it follows the proxy settings of a cloud session.
  bytes = execFileSync("curl", ["-fsSL", "--max-time", "20", SOURCE]);
} catch (error) {
  console.error(`The deslop-ui skill could not be fetched: ${error.message}`);
  process.exit(1);
}
if (!isPinned(bytes)) {
  console.error("The deslop-ui skill isn't the one that was read and pinned. Nothing was written.");
  process.exit(1);
}
mkdirSync(folder, { recursive: true });
writeFileSync(file, bytes);
console.log("The deslop-ui skill is in .claude/skills/deslop-ui.");
