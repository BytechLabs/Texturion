#!/usr/bin/env node
/**
 * What the deployed web Worker serves, asked of production after a release.
 *
 * Two classes no local gate can see:
 *
 * 1. Cache headers on files the assets layer answers before the Worker runs.
 *    They come from `apps/web/public/_headers` and `wrangler.jsonc`, and only
 *    the wire says whether they took effect.
 * 2. Public token pages. `/pay/<token>` and `/photos/<token>` answered 500 for
 *    every link a customer opened, because a dynamic page fails only at
 *    request time. A made-up token must still get a page a person can read.
 *
 * Credential-free: unauthenticated GETs of URLs any visitor can open.
 *
 * It also asks whether the API Worker runs beside its database, and whether
 * the pages carry the Next build id ship.yml computed (WEB_BUILD_ID).
 *
 * Usage: node scripts/ops/verify-app-edge.mjs [--app https://app.loonext.com] [--site https://loonext.com] [--api https://api.loonext.com] [--build-id <id>]
 */
import { verifyApiPlacement } from "./api-placement.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const at = args.indexOf(name);
  return (at === -1 ? fallback : args[at + 1]).replace(/\/$/, "");
};
const APP = arg("--app", "https://app.loonext.com");
const SITE = arg("--site", "https://loonext.com");
const BUILD_ID = arg("--build-id", process.env.WEB_BUILD_ID ?? "");
const HEADERS = { "user-agent": "loonext-release-check" };

const failures = [];
const passes = [];

async function get(url) {
  try {
    return await fetch(url, { redirect: "manual", headers: HEADERS });
  } catch (error) {
    failures.push(`${url}: network error ${String(error?.message ?? error).slice(0, 80)}`);
    return null;
  }
}

function check(ok, pass, fail) {
  if (ok) passes.push(pass);
  else failures.push(fail);
}

// Next writes the build id into the page's RSC payload as "b". Inside the HTML
// that payload is a JS string, so the quotes may be escaped.
const escapedId = BUILD_ID.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const carriesBuildId = (html) =>
  new RegExp(`\\\\?"b\\\\?":\\\\?"${escapedId}\\\\?"`).test(html);

// For a while after a deploy some of Cloudflare's machines still answer with
// the page before it, so the new one gets two minutes to arrive.
const WAIT_MS = 120_000;
const PAUSE_MS = 5000;

// 1. A hashed chunk named by the login page is immutable.
const login = await get(`${APP}/login`);
if (login) {
  let html = await login.text();

  if (BUILD_ID) {
    const until = Date.now() + WAIT_MS;
    while (!carriesBuildId(html) && Date.now() < until) {
      await new Promise((resolve) => {
        setTimeout(resolve, PAUSE_MS);
      });
      const again = await fetch(`${APP}/login`, { redirect: "manual", headers: HEADERS }).catch(
        () => null,
      );
      if (again) html = await again.text();
    }
    check(
      carriesBuildId(html),
      `the login page carries build id ${BUILD_ID}`,
      `${APP}/login does not carry "b":"${BUILD_ID}", so generateBuildId in next.config.ts was not used and every deploy still resets open tabs`,
    );
  } else {
    console.log("skip build id: WEB_BUILD_ID is not set and no --build-id was given");
  }

  const chunk = /\/_next\/static\/chunks\/[^"'\s]+\.js/.exec(html)?.[0];
  if (chunk) {
    const response = await get(`${APP}${chunk}`);
    const cache = response?.headers.get("cache-control") ?? "";
    check(
      response?.status === 200 && cache.includes("immutable") && cache.includes("max-age=31536000"),
      `hashed chunk is immutable (${cache})`,
      `${APP}${chunk} answered ${response?.status} with Cache-Control "${cache}", not a year of immutable`,
    );
  } else {
    failures.push(`${APP}/login names no /_next/static/chunks/*.js file, so the cache rule cannot be checked`);
  }
}

// The service worker must stay revalidated, or installed workers never update.
const sw = await get(`${APP}/sw.js`);
if (sw) {
  const cache = sw.headers.get("cache-control") ?? "";
  check(
    sw.status === 200 && !cache.includes("immutable") && !/max-age=[1-9]/.test(cache),
    `/sw.js is revalidated (${cache})`,
    `${APP}/sw.js answered ${sw.status} with Cache-Control "${cache}"; it must be checked on every use`,
  );
}

// The offline page is served at its own path, not redirected.
const offline = await get(`${APP}/offline.html`);
if (offline) {
  check(
    offline.status === 200,
    "/offline.html answers 200 with no redirect",
    `${APP}/offline.html answered ${offline.status}${offline.headers.get("location") ? ` to ${offline.headers.get("location")}` : ""}; the service worker cannot use a redirected copy`,
  );
}

// The manifest is cached for a day instead of fetched on every page load.
const manifest = await get(`${APP}/manifest.webmanifest`);
if (manifest) {
  const cache = manifest.headers.get("cache-control") ?? "";
  check(
    manifest.status === 200 && cache.includes("max-age=86400"),
    `manifest is cached for a day (${cache})`,
    `${APP}/manifest.webmanifest answered ${manifest.status} with Cache-Control "${cache}"`,
  );
}

const placement = await verifyApiPlacement(arg("--api", "https://api.loonext.com"), HEADERS);
(placement.ok ? passes : failures).push(placement.message);

// 2. Every public token page answers a made-up token with a page, never a 5xx.
const TOKEN = "release-check-0000000000000000";
for (const url of [`${APP}/pay/${TOKEN}`, `${APP}/photos/${TOKEN}`, `${APP}/invite/${TOKEN}`, `${SITE}/q/${TOKEN}`]) {
  const response = await get(url);
  if (!response) continue;
  check(
    response.status < 500,
    `${new URL(url).pathname.split("/")[1]} link page answers ${response.status}`,
    `${url} answered ${response.status}; a customer opening an expired or mistyped link must get a page`,
  );
}

for (const line of passes) console.log(`ok   ${line}`);
if (failures.length > 0) {
  for (const line of failures) console.error(`FAIL ${line}`);
  process.exit(1);
}
console.log(`App edge: ${passes.length} check(s) passed on ${APP} and ${SITE}.`);
