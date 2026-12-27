/**
 * Make something the first time it is asked for, and hand back the same one after.
 *
 * A zod object tries `new Function` once when it is made, and the website's script
 * policy reports that (apps/web/src/env.ts). So a module the website loads builds
 * its zod objects when they are first used, never when the module is read.
 *
 * @internal
 */
export function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => {
    made ??= { value: make() };
    return made.value;
  };
}
