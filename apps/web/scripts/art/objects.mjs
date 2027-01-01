/** Encode the Cycles masters at their display sizes. */
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const input = resolve(process.env.ART_OUT ?? ".");
const web = join(input, "site");
await mkdir(web, { recursive: true });
const master = (name) => sharp(join(input, `${name}.png`));

async function encode(image, name, large, small, quality, smallQuality, alphaQuality = 97) {
  for (const compact of [true, false]) {
    const file = join(web, `${name}${compact ? "-sm" : ""}.webp`);
    const sized = image.clone().resize({ width: compact ? small : large, withoutEnlargement: true });
    await sized
      .clone()
      .webp({ quality: compact ? smallQuality : quality, alphaQuality, smartSubsample: true, effort: 6 })
      .toFile(file);
    await sized
      .avif({ quality: 47, chromaSubsampling: "4:4:4", effort: 5 })
      .toFile(file.replace(".webp", ".avif"));
  }
}

await encode(master("torque"), "loop", 1280, 750, 79, 80, 94);
await encode(master("reverb"), "turn", 1280, 750, 79, 80, 94);
await encode(master("star-milk"), "key-star", 654, 306, 85, 83);
await encode(master("hash-lime"), "key-hash", 654, 306, 85, 83);
await encode(master("sling"), "inbox-cord", 1710, 850, 81, 76);

await encode(master("drape"), "call-cord", 1280, 750, 83, 79, 95);
await encode(master("area512"), "area-us", 1248, 670, 83, 79, 95);
await encode(master("area437"), "area-ca", 1248, 670, 83, 79, 95);
await encode(master("lou-graphite"), "key-lou", 660, 354, 83, 79, 95);

const rings = master("rings");
const { width, height } = await rings.metadata();
const half = Math.floor(width / 2);
for (const [i, name] of ["ivory", "lime"].entries()) {
  const crop = await rings
    .clone()
    .extract({ left: i * (width - half), top: 0, width: half, height })
    .png()
    .toBuffer();
  const ring = await sharp(crop).trim({ threshold: 6 }).png().toBuffer();
  await encode(sharp(ring), `cord-${name}`, 622, 244, 86, 83);
}
