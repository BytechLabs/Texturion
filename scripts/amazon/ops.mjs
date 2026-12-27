#!/usr/bin/env node
/** Runs the scripts/ops command named in OPS (scripts/amazon/build.sh). */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [name, ...args] = JSON.parse(process.env.OPS ?? "[]");
if (!/^[a-z][a-z-]*$/.test(name ?? "")) throw new Error("OPS names no scripts/ops command");

const script = join(import.meta.dirname, "..", "ops", `${name}.mjs`);
process.exit(spawnSync(process.execPath, [script, ...args], { stdio: "inherit" }).status ?? 1);
