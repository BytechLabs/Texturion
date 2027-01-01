/** What OpenNext adds to a finished page it answers from the build's files. */
const ADAPTER_STALE = /,\s*stale-while-revalidate=2592000$/;

/**
 * How a page served from the build's files may be kept by a browser or a shared
 * cache. Called by the Worker's entry (worker.mjs) on every answer.
 *
 * OpenNext lets a page be shown from an old copy for 30 days. On the app's host
 * that is a page asking for scripts the last release removed, so it is taken
 * off, as it was when the Worker rendered these pages itself.
 *
 * A page's data (`text/x-component`) shares its address with the page, and a
 * shared cache goes by the address: kept there, somebody could be shown data in
 * place of the page. Next refused a data request whose address wasn't marked as
 * one; the files are answered before Next is asked, so nothing may keep them.
 */
export function withBuiltPageCaching(response: Response): Response {
  if (!response.headers.has("x-opennext-cache")) return response;
  const now = response.headers.get("cache-control") ?? "";
  const next = response.headers.get("content-type")?.startsWith("text/x-component")
    ? "private, no-store"
    : now.replace(ADAPTER_STALE, "");
  if (next === now) return response;
  const changed = new Response(response.body, response);
  changed.headers.set("cache-control", next);
  return changed;
}
