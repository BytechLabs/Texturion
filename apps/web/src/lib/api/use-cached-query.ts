import { hashKey, notifyManager, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

/**
 * What a query already holds, for a component that must never fetch it. `useQuery` with `skipToken`
 * can't do this: every render replaces the query's own fetch function, so whoever does fetch it can't refresh.
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- The key's type doesn't say what it holds.
export function useCachedQuery<T>(queryKey: QueryKey): T | undefined {
  const cache = useQueryClient().getQueryCache();
  const queryHash = hashKey(queryKey);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const notify = notifyManager.batchCalls(onChange);
      return cache.subscribe(({ query }) => {
        if (query.queryHash === queryHash) notify();
      });
    },
    [cache, queryHash],
  );
  const read = () => cache.get<T>(queryHash)?.state.data;
  return useSyncExternalStore(subscribe, read, read);
}
