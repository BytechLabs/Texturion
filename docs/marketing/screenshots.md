# Public website screenshots

**Status: RECORD.** This lists the sources and capture settings for the screenshots in the public site.

The homepage and feature pages use real views of the app with sample data. A screenshot opens at full resolution. The separately labeled handoff example lets a visitor try a conversation with Robin. It does not send messages or make calls.

## Where each screenshot came from

The files under `apps/web/public/site/screens` are lossless WebPs. Source commits, image paths and pixel coordinates live in [screens.mjs](../../apps/web/scripts/art/screens.mjs). A comparison image can contain multiple clients, languages or revisions. Extract the selected panel without drawing over its UI. Use merged work for public claims.

| Views | Pull request |
| --- | --- |
| Maria’s scheduled reply on a computer and phone, team notes, inbox lists, call histories, saved replies and the French contact detail | [#1572](https://github.com/BytechLabs/Texturion/pull/1572) |
| French phone conversation with attachments in a team note | [#1566](https://github.com/BytechLabs/Texturion/pull/1566) |
| Automatic texts in English and French | [#1603](https://github.com/BytechLabs/Texturion/pull/1603) |
| Contact details in English | [#1495](https://github.com/BytechLabs/Texturion/pull/1495) |
| Making a task from a customer’s text | [#1484](https://github.com/BytechLabs/Texturion/pull/1484) |
| The planner on a phone | [#1468](https://github.com/BytechLabs/Texturion/pull/1468) |
| Lou’s settings and business description | [#1480](https://github.com/BytechLabs/Texturion/pull/1480) |

### Additional French views

Seven captures fill gaps in the French coverage of those pull requests. They come from the running app at [ee5006d49](https://github.com/BytechLabs/Texturion/commit/ee5006d49f015907bf9943909d691c66893cd87d), using the local API and Supabase. Brightside Plumbing is a sample workspace. Only the demo records were localized. No texts were sent, calls placed or live customer data used.

Use a fresh local demo with `scripts/dev-seed.mjs`, select Canadian French in the owner profile and choose the light theme. Use Chromium and wait for the fonts, task banner, lists and conversation to finish loading. Save the full viewport. No window chrome, retouching or device frame belongs in the source image.

| File stem | View | Viewport in CSS pixels and scale |
| --- | --- | --- |
| `inbox-desktop-fr` | Maria Alvarez in the inbox, with Sam’s water heater note | 1280 × 760 at 1.5× |
| `inbox-phone-fr` | Open the same thread, select “Ajouter au message” and “Note pour l’équipe” and draft a note to Sam about the upstairs faucet | 390 × 844 at 2× |
| `create-task-fr` | Open the menu on Maria’s text about the faucet, focus “Créer une tâche” | 390 × 844 at 2× |
| `planner-fr` | Schedule two tasks each for Dana and Sam, including the faucet visit, then open `/tasks/planner` | 420 × 908 at 2× |
| `saved-picker-fr` | In the thread, select “Ajouter au message” and “Réponse enregistrée” | 430 × 932 at 2× |
| `saved-replies-fr` | Open `/settings/templates` with the three French responses and four tags | 420 × 908 at 2× |
| `lou-fr` | Open `/lou` after adding the business description and emergency hours | 420 × 908 at 2× |

[Rebuild the images and their small previews](../../apps/web/scripts/art/README.md#screenshots) from the repository. The capture manifest stores intrinsic dimensions and previews only. `ProductScreen` passes each page just the entries it needs. The tests in `src/components/marketing/features/product-captures.test.tsx` check the filenames, dimensions, image descriptions, links, loading priorities and both locales.
