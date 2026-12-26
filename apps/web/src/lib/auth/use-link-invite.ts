import { useQuery } from "@tanstack/react-query";

import { publicEnv } from "@/env";

interface LinkInvite {
  company_name: string | null;
  invited_by: string | null;
  /** What the inviter called them. */
  name: string | null;
}

/** Null is a link that was used, replaced, cancelled or ran out. */
async function readInvite(token: string): Promise<LinkInvite | null> {
  const base = publicEnv.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
  const response = await fetch(`${base}/invite/${encodeURIComponent(token)}`, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("invite unavailable");
  return (await response.json()) as LinkInvite;
}

/** The invite behind a link, for somebody with no account yet. */
export function useLinkInvite(token: string | null) {
  return useQuery({
    queryKey: ["invite-link", token],
    queryFn: () => (token ? readInvite(token) : null),
    enabled: token !== null,
    staleTime: Infinity,
  });
}
