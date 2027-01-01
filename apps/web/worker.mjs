/**
 * The Worker's entry (`main` in wrangler.jsonc): OpenNext's, with how long a
 * finished page may be kept (src/lib/built-page-cache.ts) and the script policy
 * (src/lib/observability/script-policy.ts) put on what it answers with.
 *
 * JavaScript, because the OpenNext build writes the file it imports and a
 * typecheck runs without one.
 */
import openNext from "./.open-next/worker.js";
import { withBuiltPageCaching } from "./src/lib/built-page-cache";
import { withScriptPolicy } from "./src/lib/observability/script-policy";

const worker = {
  async fetch(request, env, ctx) {
    const response = withBuiltPageCaching(await openNext.fetch(request, env, ctx));
    const page = withScriptPolicy(request, response, env.SCRIPT_POLICY);
    if (page === null) return response;
    const mark = {
      element(element) {
        element.setAttribute("nonce", page.nonce);
      },
    };
    return new HTMLRewriter()
      .on("script", mark)
      .on('link[as="script"]', mark)
      .transform(page.response);
  },
};

export default worker;
