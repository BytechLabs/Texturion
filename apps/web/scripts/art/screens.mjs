/**
 * App screenshots from merged pull requests and the local French demo.
 * One frame at the original pixel size. Extract only, never
 * typeset, redraw, recolor or composite the interface.
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const dest = resolve(process.env.ART_OUT ?? ".");
const output = join(dest, "site/screens");
const images = {};
await mkdir(output, { recursive: true });

// Name, PR, image commit, source, left, top, width, height.
// The comparison boards include older versions and gutters between frames.
const frames = [
  [
    "inbox-desktop",
    1572,
    "006e6472406e2a9231d82b67275acfc25ec61340",
    "docs/pictures-later/night-computer.png",
    0,
    0,
    1920,
    1140,
  ],
  [
    "inbox-phone",
    1572,
    "006e6472406e2a9231d82b67275acfc25ec61340",
    "docs/pictures-later/night-phone.png",
    1176,
    0,
    560,
    1211,
  ],
  [
    "conversation-fr",
    1566,
    "2c8e004246ebe165ee4b5cfd9bbe5b6bf9dd0521",
    "docs/pictures/round1/round3-phone.png",
    800,
    0,
    390,
    844,
  ],
  [
    "inbox",
    1572,
    "823ea721208a9d249d7c22c2cd7a84c1bbc9de38",
    "docs/pictures-later/opted-out-android.png",
    808,
    0,
    780,
    1050,
  ],
  [
    "inbox-fr",
    1572,
    "ead1901908e154ff34b7b60019db1e01670074bb",
    "docs/pictures-later/french-clients.png",
    568,
    0,
    540,
    854,
  ],
  [
    "notes",
    1572,
    "006e6472406e2a9231d82b67275acfc25ec61340",
    "docs/pictures-later/night-computer.png",
    889,
    0,
    1031,
    1140,
  ],
  [
    "contact",
    1495,
    "0171f1ff4f0b0a88a2cda9c22d4f3e2ed8e55fe7",
    "docs/pictures-later/contact-website-phone.png",
    528,
    0,
    500,
    1000,
  ],
  [
    "contact-fr",
    1572,
    "c595e3b5b2200a0cb8a635d0dc66d9ffde5bba44",
    "docs/pictures-later/menu-arrows.png",
    728,
    0,
    700,
    1400,
  ],
  [
    "call-history",
    1572,
    "aa0eb171079219dfc17c599da62923bbeb10c422",
    "docs/pictures-later/call-length.png",
    690,
    400,
    650,
    713,
  ],
  [
    "call-history-fr",
    1572,
    "aa0eb171079219dfc17c599da62923bbeb10c422",
    "docs/pictures-later/french-voicemails.png",
    0,
    482,
    780,
    878,
  ],
  [
    "saved-replies",
    1572,
    "d07840a1512ab86bb5f37a870e0cbeb6dac3c3df",
    "docs/pictures-later/saved-replies-settings.png",
    668,
    0,
    640,
    1385,
  ],
  [
    "create-task",
    1484,
    "64ebeaec1bcf7b1c34aea10531347f5b129a1b7c",
    ".github/pr-pictures/tasks.png",
    23,
    51,
    464,
    1002,
  ],
  [
    "planner",
    1468,
    "75b5d0ab0a38bc0b07f62311e8a88c8fd1aaa37f",
    ".github/pr-pictures/phone-before-after.png",
    648,
    51,
    603,
    1302,
  ],
  [
    "saved-picker",
    1572,
    "d07840a1512ab86bb5f37a870e0cbeb6dac3c3df",
    "docs/pictures-later/saved-replies-picker.png",
    668,
    528,
    640,
    857,
  ],
  [
    "automatic-texts",
    1603,
    "92f938dc98a9a14d511d13c5011a1050e024e639",
    "automatic-texts/website-phone-before-after.png",
    804,
    122,
    780,
    1240,
  ],
  [
    "automatic-texts-fr",
    1603,
    "92f938dc98a9a14d511d13c5011a1050e024e639",
    "automatic-texts/website-dark-french.png",
    664,
    119,
    640,
    1444,
  ],
  [
    "lou",
    1480,
    "42d39be1857743e07aef1a7ed6151f5008d016a0",
    "docs/pictures-later/contacts-website-2.png",
    2240,
    0,
    420,
    908,
  ],
];

function git(...args) {
  return execFileSync("git", ["-C", import.meta.dirname, ...args], {
    maxBuffer: 32 * 1024 * 1024,
  });
}

// The French views missing from the comparison boards were captured in
// the running app. Keep the lossless published pixels as the default source.
const french = [
  "inbox-desktop-fr",
  "inbox-phone-fr",
  "create-task-fr",
  "saved-picker-fr",
  "saved-replies-fr",
  "planner-fr",
  "lou-fr",
];

const pixels = (image) => image.removeAlpha().raw().toBuffer();

async function encode(name, panel, origin) {
  if (process.argv.includes("--png")) {
    await panel.clone().png().toFile(join(output, `${name}.png`));
  }
  const to = join(output, `${name}.webp`);
  const { width, height, size } = await panel.clone().webp({ lossless: true, effort: 6 }).toFile(to);
  if (!(await pixels(sharp(to))).equals(await pixels(panel))) {
    throw new Error(`Pixel mismatch for ${name} from ${origin}`);
  }
  // Only the small preview is resampled. It sits behind the opaque
  // image during a slow download and is never used for zoom.
  const tiny = await sharp(to).resize({ width: 40 }).webp({ quality: 24 }).toBuffer();
  images[name] = { width, height, preview: tiny.toString("base64") };
  console.log(`${origin} ${name} ${width} × ${height}, ${size} bytes`);
}

if (process.argv.includes("--fetch")) {
  const commits = new Set(frames.map((row) => row[2]));
  git("fetch", "--no-tags", "--no-write-fetch-head", "origin", ...commits);
}
for (const [name, pr, commit, path, left, top, width, height] of frames) {
  const source = git("cat-file", "blob", `${commit}:${path}`);
  await encode(name, sharp(source).extract({ left, top, width, height }), `#${pr}`);
}
for (const name of french) {
  const path = process.env.CAPTURE_DIR
    ? join(process.env.CAPTURE_DIR, `${name}.png`)
    : join(import.meta.dirname, "../../public/site/screens", `${name}.webp`);
  const source = await readFile(path);
  await encode(name, sharp(source), "fr-CA");
}
await writeFile(join(dest, "screens.json"), `${JSON.stringify(images, null, 2)}\n`);
