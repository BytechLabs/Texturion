# Font licenses

Every typeface this web app serves, and the license that has to travel with it.

**Serving a `.woff2` from our own origin is redistribution.** That is what makes
these files an obligation rather than a courtesy: SIL OFL 1.1 §2 permits the
redistribution outright, but only "provided that each copy contains the above
copyright notice and this license". So a font whose license is not in this
directory is one we are shipping outside its terms.

All five families are bundled locally. The same license travels with each
subset of a family, including the smaller Golos Text used on the first screen.

| Family | Where it renders | Loaded by | License | Upstream | File here |
|---|---|---|---|---|---|
| Golos Text | App shell, public examples, wordmark and ringing phones (GolosText-Line subset) | `next/font/local`, `src/lib/app/fonts.ts` and `src/lib/marketing/fonts.ts` | SIL OFL 1.1 | github.com/googlefonts/golos-text | `GolosText-OFL.txt` |
| Inter | Root document fallback | `next/font/local`, `src/app/root-document.tsx` | SIL OFL 1.1 | github.com/rsms/inter | `Inter-OFL.txt` |
| Bricolage Grotesque | Public page display text | `next/font/local`, `src/lib/marketing/fonts.ts` | SIL OFL 1.1 | github.com/ateliertriay/bricolage | `BricolageGrotesque-OFL.txt` |
| Hanken Grotesk | Marketing body | `next/font/local`, `src/lib/marketing/fonts.ts` | SIL OFL 1.1 | github.com/marcologous/hanken-grotesk | `HankenGrotesk-OFL.txt` |
| Spline Sans Mono | Numbers and dates on public pages | `next/font/local`, `src/lib/marketing/fonts.ts` | SIL OFL 1.1 | github.com/SorkinType/SplineSansMono | `SplineSansMono-OFL.txt` |

Each file is the upstream `OFL.txt`/`LICENSE.txt` verbatim, copyright line
included. Do not hand-edit them.

## Subsetting

`src/app/fonts/GolosText.woff2` is a latin subset produced by
`scripts/subset-app-fonts.mjs` from `scripts/fonts-src/GolosText-Variable.ttf`.
The same script derives `GolosText-Line.woff2` from that file, preserving
its variable weights and keeping just the glyphs used by the wordmark, the
receiver and the ringing screens in both languages. Both files are covered
by `GolosText-OFL.txt`.

`BricolageGrotesque.woff2`, `HankenGrotesk.woff2` and `SplineSansMono.woff2`
are Google Fonts' latin-subset files with their variation axes narrowed to the
values the marketing CSS renders, made by `scripts/instance-marketing-fonts.mjs`
from the untouched Google files in `scripts/fonts-src/marketing/` (#640). That
is a modification of the same kind, under the same licenses.

The shared link cards use Hanken Grotesk at weight 580. The static TTF in
`scripts/fonts-src/marketing/` comes from the Hanken Grotesk variable source
beside it. See the [build instructions](../../../../scripts/art/README.md#social-cards).

## Adding a font

Put its license in this directory and add a row, in the same commit that adds the
font. `packages/shared/src/font-licenses.test.ts` fails otherwise — this
directory went a whole release with Inter missing precisely because the
obligation was met from memory rather than by a check.

The wider third-party asset list — icons, map tiles, geocoding, AI models —
lives in `docs/THIRD-PARTY-ASSETS.md`.
