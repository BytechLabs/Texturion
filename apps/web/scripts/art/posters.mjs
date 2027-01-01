/**
 * Render the first frame from the website's own mesh, type, lens and shader.
 * Everything Chromium loads is fulfilled here. No dev server is needed.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";
import ts from "typescript";

// libaom chooses the number of AV1 tiles from the available threads.
sharp.concurrency(2);
const out = resolve(process.env.ART_OUT ?? ".");
const src = fileURLToPath(new URL("../../src/", import.meta.url));
const font = await readFile(join(src, "app/fonts/GolosText.woff2"));
const mesh = await readFile(join(out, "site/receiver-2.bin"));
const sources = new Map();
for (const name of ["receiver", "motion"]) {
  const code = await readFile(join(src, "components/marketing/hero", `${name}.ts`), "utf8");
  const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext };
  sources.set(`/${name}`, ts.transpileModule(code, { compilerOptions }).outputText);
}
const web = join(out, "site");
await mkdir(web, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (sources.has(path)) {
      return route.fulfill({ contentType: "text/javascript", body: sources.get(path) });
    }
    if (path === "/font") return route.fulfill({ contentType: "font/woff2", body: font });
    if (path === "/mesh") return route.fulfill({ contentType: "application/octet-stream", body: mesh });
    if (path === "/master") return route.fulfill({ contentType: "image/png", path: join(out, "line.png") });
    if (path !== "/") return route.abort();
    return route.fulfill({
      contentType: "text/html",
      body: `<!DOCTYPE html><style>
      @font-face { font-family:Golos; src:url(/font); font-weight:400 900 }
      body{margin:0;background:#f3f2ec;color:#161712;overflow:hidden}
      img{position:absolute;width:724px;transform:translate(-50%,-66.6666667%);left:73%;top:47.75%;filter:drop-shadow(10px 17px 19px rgb(31 27 10 /.24))}
      div{font:600 54px/1 Golos;position:absolute;letter-spacing:-.057em;top:46px;left:52px}
      span{color:#66801f}
    </style><body><div>Lo<span>o</span>next</div></body>`,
    });
  });
  await page.goto("http://art.localhost/");
  for (const vertical of [false, true]) {
    for (const dim of [false, true]) {
      const name = `line${vertical ? "-portrait" : ""}${dim ? "-dark" : ""}`;
      const { master, shaded } = await page.evaluate(
        async ({ portrait, dark }) => {
          const { createReceiver, readMesh } = await import("/receiver");
          const { restingAngle } = await import("/motion");
          await document.fonts.load("600 169px Golos");
          const geometry = await readMesh(await fetch("/mesh"));
          const canvas = document.createElement("canvas");
          canvas.width = portrait ? 2560 : 1920;
          canvas.height = portrait ? 3840 : 3600;
          const gl = canvas.getContext("webgl2", {
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: true,
          });
          if (!gl) throw new Error("WebGL 2 is required for the offline render.");
          const receiver = createReceiver(gl, geometry, "Golos", portrait);
          receiver.paint(
            { ...restingAngle(portrait), w: canvas.width / 10, cx: 0.5, cy: 2400 / canvas.height },
            dark,
          );
          const frame = document.createElement("canvas");
          const w = canvas.width;
          frame.width = w;
          frame.height = canvas.height;
          const ctx = frame.getContext("2d");
          ctx.shadowColor = portrait ? "rgba(31,27,10,0.20)" : "rgba(31,27,10,0.223)";
          ctx.shadowOffsetX = (portrait ? 0.016 : 0.0185) * w;
          ctx.shadowOffsetY = (portrait ? 0.024 : 0.027) * w;
          ctx.shadowBlur = (portrait ? 0.035 : 0.0295) * 2 * w;
          ctx.drawImage(canvas, 0, 0);
          const png = (item) => item.toDataURL().split(",")[1];
          const result = { master: png(canvas), shaded: png(frame) };
          receiver.dispose();
          gl.getExtension("WEBGL_lose_context")?.loseContext();
          return result;
        },
        { portrait: vertical, dark: dim },
      );
      await writeFile(join(out, `${name}.png`), Buffer.from(master, "base64"));
      const art = sharp(Buffer.from(shaded, "base64"));
      const largest = vertical ? 1080 : 1040;
      if (!dim) {
        await art
          .clone()
          .resize(largest)
          .webp({ quality: 82, alphaQuality: 78, effort: 6, smartSubsample: true })
          .toFile(join(web, `${name}.webp`));
      }
      // Leave enough pixels for the lettering and grille when the browser
      // samples a fractional CSS width. The compressed alpha carries the shadow.
      const sizes = [
        ["-small", 496, 48],
        ["-medium", vertical ? 960 : 880, 45],
        ["", largest, 49],
      ];
      for (const [suffix, width, quality] of sizes) {
        await art
          .clone()
          .resize(width)
          .avif({ quality, effort: 6, chromaSubsampling: "4:4:4" })
          .toFile(join(web, `${name}${suffix}.avif`));
      }
      console.log(name);
    }
  }
  await page.evaluate(async () => {
    const image = new Image();
    image.src = "/master";
    await image.decode();
    document.body.append(image);
  });
  await sharp(await page.screenshot())
    .resize(1200)
    .jpeg({ quality: 94, mozjpeg: true })
    .toFile(join(out, "line-share.jpg.bin"));
} finally {
  await browser.close();
}
