import { useMutation } from "@tanstack/react-query";

import { useActiveCompany } from "@/lib/company/provider";
import { recentClientErrors } from "@/lib/observability/recent-errors";

import { apiFetch } from "./client";

/** POST /v1/support: a message to us. `about` names the notice it was opened from. */
export function useSendSupportMessage(about?: string) {
  const { companyId } = useActiveCompany();
  return useMutation({
    mutationFn: (message: string) =>
      apiFetch<{ reply_to: string }>("/v1/support", {
        method: "POST",
        companyId,
        body: { message, about, platform: "web", recent_errors: recentClientErrors() },
      }),
  });
}
