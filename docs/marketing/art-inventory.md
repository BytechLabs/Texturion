# Public website art

**Status: CURRENT DIRECTION.** Use this inventory when adding or replacing site artwork.

The [art source and instructions](../../apps/web/scripts/art/README.md) cover the
receiver, keys, cables, example job photos and link cards. The site serves the
production files from `apps/web/public/site/`. Keep the PNG masters outside the build.

Use [the screenshot inventory](screenshots.md) for app captures. Each picture
in `site/screens/` has a corresponding entry in
[the manifest](../../apps/web/src/components/marketing/screens.json) with the
size and preview of the full image.

## Placement

| Artwork | Where it appears |
| --- | --- |
| Receiver and coiled cord | Homepage, account pages and social cards |
| Incoming call and three phones | Homepage and team calling |
| Inbox cable and team screens | Shared inbox and feature pages |
| Thermostat and drain | Sample conversations on the homepage and trade pages |
| Area codes | Business number page |
| Star and hash keys | Plans on the homepage and pricing page |
| Lou key | Lou’s page |
| Two coiled letters | Footer wordmark |

After building, run `pnpm --filter @loonext/web test:marketing-links` to
check media references and the English and French links. Replace retired
assets and their sources together. Keep the images and scripts used to
regenerate the current set.
