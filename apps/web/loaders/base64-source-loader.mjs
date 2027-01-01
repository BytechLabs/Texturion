import { readFileSync } from "node:fs";

/**
 * Hand a `.bin` file to the bundler as base64 text, at build time.
 *
 * The Worker has no repo on disk, so a picture or font that a page draws with
 * has to travel inside the bundle. Real endings (`.jpg`, `.ttf`) belong to
 * Next's own rules, which answer with a URL, so these files end in `.bin`.
 *
 * It reads the file itself: a loader is handed text, which breaks binary.
 */
export default function base64SourceLoader() {
  // The bundler calls a loader with its own context as `this`.
  // oxlint-disable-next-line oxc/no-this-in-exported-function
  return `export default ${JSON.stringify(readFileSync(this.resourcePath, "base64"))};`;
}
