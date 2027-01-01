import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";

import { localizedPath, TRANSLATED_PAGES } from "../src/lib/marketing/translated-pages.ts";

const origin = "https://loonext.com";
const dom = new Window();
const parser = new dom.DOMParser();
const errors = [];
const sharedLabels = new Set([
  "Loonext", "Bytech Labs", "Loonext Pro", "Loonext Starter", "Pro", "Starter",
  "Loonext vs Heymarket", "Loonext vs Quo", "Heymarket Standard", "Quo", "Quo Starter",
  "Canada", "CA, Canada", ", Canada", "HVAC", "Salons",
  "Notes", "Questions", "(437) Ontario", "Alex B", "Nadia Osei", "Ray Delgado",
  "Alicia G", "Bri L", "Dale K", "Dan R", "Diane Alvarez", "Greg P", "Jordan P",
  "Karen H", "Karen M", "Karen Mullins", "Marcus O", "Marcus T", "Morgan W", "Nadia K", "Robin Hill",
  "Nguyen family", "Priya R", "Rivera, D.", "The Hendersons", "Theo B",
  "Firebase Cloud Messaging", "STOP", "us-east-2", "{first_name}",
  "Province", "Alberta", "Saskatchewan", "Manitoba", "Ontario", "PRDKMO",
  "Telnyx", "Stripe", "Supabase", "Amazon Web Services", "Resend", "GoogleFirebase Cloud Messaging", "PostHog",
  "Authorization: Bearer lnx_…", "Loonext-Signature: t=…,v1=…", "Loonext-Api-Version",
]);
const visibleLabels = "h1,h2,h3,h4,h5,p,li,a,button,label,summary,span,dt,dd,th,td,figcaption,blockquote";
let pages = 0;
let links = 0;
let labels = 0;

function allowedSharedLabel(label) {
  const withoutTime = label.replace(/\s*\d{1,2}:\d{2} [AP]M$|\s*\d+[mh]$/u, "");
  return sharedLabels.has(withoutTime) || !/\p{L}/u.test(withoutTime) ||
    /^[A-Z]{1,2}$/u.test(withoutTime) || withoutTime === "o" ||
    /^[^\s@]+@loonext\.com$/u.test(withoutTime) || /^\d+[a-z]$/u.test(withoutTime) ||
    /^\(\d{3}\) · Toronto$/u.test(withoutTime) || /^Jordan P · \(\d{3}\) \d{3}-\d{4}$/u.test(withoutTime);
}

function developerIdentifier(path, label) {
  return path === "/fr/developpeurs" && /^(?:\/?public\/v\d+|(?:GET|POST|DELETE) \/[a-z/:]+|[a-z]+[:.][a-z_]+)$/u.test(label);
}

function renderedLabels(document) {
  for (const element of document.querySelectorAll("script,style,template,svg,code,pre,[hidden],a[hreflang=en]")) {
    element.remove();
  }
  return new Set(Array.from(document.body.querySelectorAll(visibleLabels),
    (element) => element.textContent.replaceAll(/\s+/gu, " ").trim()).filter(Boolean));
}

function readPage(path) {
  const file = new URL(`../.next/server/app${path === "/" ? "/index" : path}.html`, import.meta.url);
  return parser.parseFromString(readFileSync(file, "utf8"), "text/html");
}

for (const page of TRANSLATED_PAGES) {
  if (page.index === false) continue;
  const document = readPage(page.fr);
  if (document.documentElement.lang !== "fr-CA") {
    errors.push(`${page.fr}: expected lang="fr-CA"`);
  }
  const openGraphLocale = document.querySelector('meta[property="og:locale"]');
  if (openGraphLocale?.getAttribute("content") !== "fr_CA") {
    errors.push(`${page.fr}: expected og:locale="fr_CA"`);
  }
  pages += 1;

  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href");
    const target = new URL(href, new URL(page.fr, origin));
    if (target.origin !== origin || anchor.getAttribute("hreflang") === "en") continue;
    links += 1;
    const expected = localizedPath(target.pathname, "fr-CA");
    if (expected !== target.pathname) {
      errors.push(`${page.fr}: ${href} should link to ${expected}`);
    }
    if (["/signup", "/login"].includes(target.pathname) && target.searchParams.get("lang") !== "fr-CA") {
      errors.push(`${page.fr}: ${href} should carry lang=fr-CA`);
    }
  }

  const english = renderedLabels(readPage(page.en));
  const french = renderedLabels(document);
  labels += french.size;
  for (const label of french) {
    if (english.has(label) && !allowedSharedLabel(label) && !developerIdentifier(page.fr, label) &&
        !(page.fr === "/fr/sous-traitants" && /^@cf\/[\w./-]+(?:, @cf\/[\w./-]+)*$/u.test(label))) {
      errors.push(`${page.fr}: identical English and French label ${JSON.stringify(label)}`);
    }
  }
}

await dom.happyDOM.close();
console.log(`Checked ${pages} French pages, ${labels} rendered labels, and ${links} internal links.`);

// Check built URLs, including responsive picture sources and the optional
// receiver mesh in the browser bundle. Neither a screenshot manifest nor a
// single viewport sees all the files the Worker needs.
function filesUnder(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

const media = fileURLToPath(new URL("../public/site/", import.meta.url));
const shipped = new Set(filesUnder(media).map((file) => `/site/${relative(media, file).split(sep).join("/")}`));
const referenced = new Set();
for (const [folder, include] of [["server/app", /\.html$/u], ["static/chunks", /\.(js|css)$/u]]) {
  const root = fileURLToPath(new URL(`../.next/${folder}/`, import.meta.url));
  for (const file of filesUnder(root)) {
    if (!include.test(file)) continue;
    for (const [url] of readFileSync(file, "utf8").matchAll(/\/site\/[\w./-]+\.[a-z0-9]+\b/gu)) referenced.add(url);
  }
}
for (const url of referenced) if (!shipped.has(url)) errors.push(`Missing website asset ${url}`);
for (const url of shipped) if (!referenced.has(url)) errors.push(`Unused website asset ${url}`);
console.log(`Checked ${shipped.size} website assets against the production build.`);
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
}
