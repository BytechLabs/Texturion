# One line. Every phone.

One business number rings on several phones. Follow a single caller into the team's shared inbox. The still image, live receiver and social image come from the same shell. Each view uses the type and colours of its context. The handset uses the Golos wordmark. The example inbox uses the app's own tokens. The large titles sit outside it.

The site ships prebuilt media in `public/site`. None of the tools here run during a web build.

## Changing the interaction

- `src/components/marketing/hero/hero.tsx` renders both scenes on the server. The title is real heading text with separate SVG lettering for English and French. Keep the text and curves together when changing it.
- `hero/exchange.tsx` enhances the two frames only when both fit, motion is allowed, and the browser can pin them at their natural size. The header links and pricing remain ordinary links. The “See it work” link and the browser scroll bar lead to the same second frame.
- `hero/motion.ts` maps one screen of travel to the title, camera, iris and phones. The camera centres on the mouthpiece. `restingAngle` is also the basis for the cord and the stills.
- `hero/hero.module.css` has two small ink drawings, one for each angle. The first frame starts with the drawing, then a matching AVIF covers it. When an AVIF fails to decode, `watchPoster` tries the WebP. The drawing remains usable if both fail.
- `hero/experience.ts` respects reduced motion, reduced data, refresh speed, connection and hardware hints. The lightest mode shows two ordinary sections. An intermediate mode animates the poster with scroll. The most capable mode can add a moving 3D receiver. A poster taking longer than 1.5 seconds, software rendering, slow frames or a lost graphics context leave the poster in place. The renderer uses one indexed draw, at most 2.5 million pixels and a spring that comes to rest. Going offscreen cancels a pending model fetch and releases its buffers.
- The inbox opens on actual app captures. Select “Try a handoff” or follow Robin’s call to open the interactive example. “See the app” restores the screenshots. `home/handoff.ts` runs the example on an explicit click. It brings Robin's call, photo and replies into both views, with a private note only on the team side. A wheel, touch, key, new selection, history navigation or motion preference change interrupts it. With reduced motion, selecting the example shows the completed conversation immediately. Without JavaScript, the screenshots are links to the full-size files and “Example inbox” and “See the app” switch views with ordinary anchors. Sample data lives in `src/i18n/marketing/inbox-example.ts`. The demo has no phone, messaging or AI connection.

The inbox and the trade examples share `customer-photo.tsx`. Its small drawings in `customer-photo.module.css` show the thermostat code or the drain even before the customer photo loads. If you change either photo, update the drawing and its descriptions in both languages. Keep the description on the frame so it is still available when the file is missing.

To check the photos in WebKit, try `/for/hvac` and `/fr/plombiers` at 320 and 390 CSS pixels. Delay the photo and scroll down from the top of the page. Check that the browser requests it and that it replaces the drawing without moving the text. Repeat with a failed download and check for a broken image icon.

On a phone, start at the top and scroll to the inbox with motion enabled. The coil extends past both edges of the viewport. Centre the image inside that frame even before it has an intrinsic width, or the browser may never request it. In the lightest mode the site deliberately leaves this coil out.

## Regenerating the original assets

Work from `apps/web` with the repository's Node dependencies installed. Use a scratch directory to keep the large PNG masters out of the Next build.

```sh
export ART_OUT="$(mktemp -d)"
printf '%s\n' "$ART_OUT"
```

### Receiver

`receiver.py` extracts the shell from a signed distance field, simplifies it and projects the vertices back to the surface. It adds the ear pieces and socket and bakes ambient occlusion with a fixed random seed. The dimensions are millimetres. The wire format is a zlib stream. After decompression, the first four bytes give the little-endian vertex count. Vertices and triangle indices are separate blocks of byte columns. Each column contains the difference from the previous row modulo 256, starting from zero. `hero/receiver.ts` decodes them using `DecompressionStream` and restores the rows. Each vertex contains three signed 16-bit coordinates at 225 units per millimetre, three signed 8-bit normals, a material byte, an occlusion byte and padding. The rest is a list of unsigned 16-bit triangle indices. `hero/receiver.ts` adds the moving cable.

With a Python virtual environment, Chromium for Playwright and WebGL 2 available, run the following. The versions below produced the checked-in mesh.

```sh
python -m pip install numpy==2.3.5 scipy==1.17.0 scikit-image==0.26.0 trimesh==5.2.6 embreex==4.4.0.post1 fast-simplification==0.2.0
OPENBLAS_NUM_THREADS=1 python scripts/art/receiver.py
node scripts/art/posters.mjs
```

Set `AO=8` for a faster geometry proof. The default is 144 rays per vertex. The poster script runs the site's renderer in a local browser and writes four transparent PNG masters, twelve AVIFs, two WebP backups and a social background. If only the lighting or camera changed, copy `public/site/receiver-2.bin` to `$ART_OUT/site` and run the poster step alone.

### Keycaps and cords

Use Blender 4.3.2 with Cycles. The orthographic camera, lighting, cable curves and keycap profiles live in `objects.py`. For test renders set `PROOF=1` and use a separate output directory. Each production job writes a transparent PNG. The browser selects one of two widths, in AVIF or WebP, using the sources in `phone-art.tsx`.

```sh
python -m pip install fonttools
fonttools varLib.instancer scripts/fonts-src/GolosText-Variable.ttf wght=550 --output "$ART_OUT/digit.ttf"
for name in star-milk hash-lime rings sling torque reverb drape area512 area437 lou-graphite
do
  JOB="$name" blender -b --factory-startup --python-exit-code 1 --python scripts/art/objects.py
done
node scripts/art/objects.mjs
```

The two area codes match the fictional examples on the number pages. The Lou key uses the eight-dot mark from the app. The three answer buttons and call log on the calling page share local state. There is no telephony connection.

### The wordmark

To change the words on the ringing screens, update the English and French text in `scripts/subset-app-fonts.mjs` and regenerate both Golos Text subsets. The small one loads on the first screen. The complete app alphabet is available to the interactive examples on demand.

```sh
python -m pip install fonttools==4.68.0 brotli==1.2.1
node scripts/subset-app-fonts.mjs
```

### Screenshots

The [capture index](../../../../docs/marketing/screenshots.md) lists source revisions and views. The full-resolution files in `public/site/screens` are the same images visitors can inspect by selecting a screenshot. The embedded 40-pixel previews in `src/components/marketing/screens.json` reserve each frame and provide colour during a slow load. Only the relevant entries are sent with a page.

```sh
ART_OUT="$ART_OUT" node scripts/art/screens.mjs --fetch --png
```

The seven additional French views use the lossless captures already in `public/site/screens`. For a new set, export `CAPTURE_DIR` to a directory containing the seven full-size PNGs named in the capture index before running this command. The app, business description, tasks and messages all come from the local demo. Review the resulting files for customer information and unexpected overlays before copying them. The updated captures must be stored as lossless WebPs so future builds can rebuild the same previews without a running demo.

Omit `--fetch` when the original commits are already in the clone. Omit `--png` to skip the reference copies. Copy only the generated WebPs to `public/site/screens` and the matching JSON to `src/components/marketing`. The script checks every encoded pixel against the source. Include a localized description with each new screen. Test opening, zooming, closing, blocking and retrying the image as well as switching back from the interactive example.

### Social cards

Use the variable Hanken Grotesk source for the static font that Next.js embeds
in both homepage cards. Run from `apps/web` with fontTools 4.61.1. The fixed
timestamp keeps the output reproducible.

```sh
export SOURCE_DATE_EPOCH=1798379023
python -m fontTools.varLib.instancer scripts/fonts-src/marketing/HankenGrotesk-Variable.ttf wght=580 --output "$ART_OUT/Share.ttf"
python -m fontTools.subset "$ART_OUT/Share.ttf" --unicodes='U+0020-007E,U+00A0-017F,U+2000-206F,U+20AC' --output-file="$ART_OUT/HankenGrotesk-share.ttf"
cmp "$ART_OUT/HankenGrotesk-share.ttf" scripts/fonts-src/marketing/HankenGrotesk-share.ttf.bin
```

### Shipping a change

Compare the render at phone and desktop sizes, in both themes, with WebGL enabled and disabled. Copy the web art and mesh from `$ART_OUT/site` into `public/site`. Leave PNG reference files in the scratch directory. Keep the social JPG in `scripts/art-src` for Next's build-time cards. For a new binary layout version, update the filename in the loader as well. The PNG masters and Blender are never served.

Before release try “See it work”, “Answer”, “Try a handoff”, the customer list, the team and customer views and Lou's summary. Test a direct visit to `/#inbox`, interrupted scrolling, keyboard navigation, and a return trip through browser history. Check both country prices and signup links. See `hero/motion.test.ts`, `home/inbox-example.test.tsx` and `pricing/plan-picker.test.tsx` for the corresponding assertions.
