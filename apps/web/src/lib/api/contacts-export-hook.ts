import { useMutation } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";

import type { ContactFieldFilter } from "./contacts";
import { apiFetch } from "./client";
import { fetchContactsExport, triggerBlobDownload } from "./contacts-export";

/** Downloads the contacts the list shows, honoring the active search `q`. */
export function useExportContacts() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: async (
      input:
        | string
        | { q: string; tagId?: string; field?: ContactFieldFilter; ids?: string[] },
    ) => {
      const selection = typeof input === "string" ? { q: input } : input;
      const { blob, filename } = await fetchContactsExport(apiFetch, companyId, selection);
      triggerBlobDownload(blob, filename);
      return { filename };
    },
  });
}
