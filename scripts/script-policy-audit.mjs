#!/usr/bin/env node
/**
 * Loads the built web Worker and checks that its pages run under the script
 * policy (apps/web/src/lib/observability/script-policy.ts).
 *
 *   node scripts/script-policy-audit.mjs      # after `opennextjs-cloudflare build`
 *
 * A script that missed its value is a blank page or a dead button on the
 * product, and `next start` can't show it: only the Worker sends the policy.
 */
import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";

import { chromium } from "playwright";

const PORT = 3187;
const BASE = `http://localhost:${PORT}`;
/** A page rendered for each visit, one built ahead of time, and one that only reports. */
const PAGES = [
  { path: "/login", enforced: true },
  { path: "/photos/no-such-link", enforced: true },
  { path: "/pricing", enforced: false },
];

const failures = [];
// A release puts the finished pages among the Worker's files, and a build alone doesn't.
execFileSync("pnpm", ["exec", "opennextjs-cloudflare", "populateCache", "local"], {
  cwd: join(import.meta.dirname, "..", "apps/web"),
  stdio: ["ignore", "ignore", "inherit"],
});
const worker = spawn(
  "pnpm",
  ["exec", "wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1"],
  {
    cwd: join(import.meta.dirname, "..", "apps/web"),
    detached: true,
    env: { ...process.env, CI: "1" },
    stdio: ["ignore", "ignore", "inherit"],
  },
);

async function workerAnswers() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await fetch(`${BASE}/login`);
      return;
    } catch {
      await new Promise((resolve) => { setTimeout(resolve, 2000); });
    }
  }
  throw new Error("The web Worker never answered.");
}

async function audit(browser, { path, enforced }) {
  const page = await browser.newPage();
  const refused = [];
  page.on("console", (message) => {
    if (message.text().startsWith("refused:")) refused.push(message.text());
  });
  await page.addInitScript(() => {
    addEventListener("securitypolicyviolation", (event) => {
      if (event.effectiveDirective.startsWith("script-src") || event.effectiveDirective === "worker-src") {
        console.log(`refused: ${event.blockedURI} ${event.sourceFile}:${event.lineNumber} ${event.sample}`);
      }
    });
  });
  // The policy is asked before the network is, so nothing has to be fetched from elsewhere.
  await page.route((url) => url.origin !== BASE, (route) => route.abort());
  const response = await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  const header = enforced ? "content-security-policy" : "content-security-policy-report-only";
  if (!(await response.allHeaders())[header]?.includes("'nonce-")) {
    failures.push(`${path} came without its script policy.`);
  }
  // React has taken over the page once its elements carry React's own keys.
  await page
    .waitForFunction(() =>
      [...document.querySelectorAll("body *")].some((element) =>
        Object.keys(element).some((key) => key.startsWith("__react"))), null, { timeout: 30_000 })
    .catch(() => failures.push(`${path} never became interactive.`));
  failures.push(...refused.map((line) => `${path} ${line}`));

  if (enforced) {
    const ran = await page.evaluate(async () => {
      const image = document.createElement("div");
      image.innerHTML = '<img src="data:," onerror="window.scriptPolicyAudit = true">';
      document.body.append(image);
      await new Promise((resolve) => { setTimeout(resolve, 500); });
      return window.scriptPolicyAudit === true;
    });
    if (ran) failures.push(`${path} ran a script that was not part of the page.`);
  }
  await page.close();
}

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
try {
  await workerAnswers();
  for (const page of PAGES) await audit(browser, page);
} finally {
  await browser.close();
  if (worker.pid) process.kill(-worker.pid);
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`script-policy-audit: ${PAGES.length} pages run under the policy.`);
