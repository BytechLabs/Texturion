import { queryOptions, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';

import { useT } from "@/i18n/provider";
import { useCompanyId } from "@/lib/company/provider";

import { CONTACT_IMPORT_COLUMN_FIELD, CONTACT_IMPORT_CONSENT_FIELD, CONTACT_IMPORT_CONSENT_VALUE, CONTACT_IMPORT_VCARD_PROPERTY_FIELD, formatContactImportColumn, formatVCardProperty } from '@loonext/shared';
import type { ContactImportColumnDeclaration, Locale, VCardPropertyDeclaration } from '@loonext/shared';

import { apiFetch } from "./client";
import { keys } from "./keys";
import { nextCursorParam } from "./pagination";
import type { TrashTarget } from "./trash";
import type {
  Contact,
  ContactDetail,
  ContactListItem,
  ContactTag,
  ConversationDetail,
  ImportResult,
  OptOut,
  Page,
} from "./types";

export function fetchContactsPage(
  companyId: string,
  q: string,
  cursor?: string,
  /**
   * #459: read digits as keypad letters too (2 is ABC, so 262 finds "Bob").
   * Opt-in, because in a search box "416" means an area code and quietly
   * returning names as well would answer a question nobody asked.
   */
  t9 = false,
  /**
   * #291: narrow to one answer in one of the workspace's own fields. Both
   * halves or neither — the server refuses a field with no value, because
   * "has any answer" and "has none" are different questions and guessing
   * either would filter somebody's list by a rule they did not choose.
   */
  field?: ContactFieldFilter,
  /** #695: only contacts carrying this workspace tag. */
  tagId?: string,
  signal?: AbortSignal,
  sort?: ContactSort,
): Promise<Page<ContactListItem>> {
  // List rows carry `opted_out` (the G6 opted-out badge) and
  // `last_activity_at` (the G6 "Last activity" column — conversation
  // activity, null when the contact has never texted).
  return apiFetch<Page<ContactListItem>>("/v1/contacts", {
    companyId,
    signal,
    searchParams: {
      q: q === "" ? undefined : q,
      cursor,
      t9: t9 && q !== "" ? "1" : undefined,
      field: field?.key,
      // Sent even when empty: "" is a real answer on a custom field, and
      // dropping it would silently widen the list back to everybody.
      value: field ? field.value : undefined,
      tag_id: tagId,
      sort,
    },
  });
}

/** #291 — one field, one answer. Two conditions combined is a report. */
export interface ContactFieldFilter {
  key: string;
  value: string;
}

export type ContactSort = "name" | "recent" | "added";

/** Contacts table — trgm-backed search via `q` (G6), keypad letters via `t9`. */
export function useContacts(
  q = "",
  options: {
    t9?: boolean;
    field?: ContactFieldFilter;
    tagId?: string;
    sort?: ContactSort;
    enabled?: boolean;
  } = {},
) {
  const companyId = useCompanyId();
  const trimmed = q.trim();
  const t9 = options.t9 === true;
  const {field} = options;
  const { tagId, sort } = options;
  return useInfiniteQuery({
    // The flag is part of the key: the same digits mean a different result set
    // with names folded in, and sharing a cache entry would show one caller the
    // other's answer. #291: the FILTER is part of it for the same reason — a
    // filtered list sharing a cache entry with an unfiltered one would show
    // rows the filter excludes.
    queryKey: [
      ...keys.contacts.list(companyId, trimmed),
      t9 ? "t9" : "n",
      field ? `${field.key}=${field.value}` : "all",
      tagId ? `tag=${tagId}` : "any-tag",
      sort ?? "default",
    ],
    // The signal lets a superseded search cancel its request.
    queryFn: ({ pageParam, signal }) =>
      fetchContactsPage(companyId, trimmed, pageParam, t9, field, tagId, signal, sort),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursorParam,
    enabled: options.enabled ?? true,
    // Keep the previous result set visible while a new search term resolves —
    // each keystroke moves to a fresh (uncached) query key, which otherwise
    // collapsed the whole table to skeleton (+ lost loaded pages + scroll).
    placeholderData: (previous) => previous,
  });
}

/** GET /v1/contacts/:id, shared by the hook and the list rows that prefetch it. */
export function contactDetailOptions(companyId: string, contactId: string) {
  return queryOptions({
    queryKey: keys.contacts.detail(companyId, contactId),
    queryFn: ({ signal }) =>
      apiFetch<ContactDetail>(`/v1/contacts/${contactId}`, {
        companyId,
        signal,
      }),
  });
}

/** GET /v1/contacts/:id — includes the app-side `opted_out` flag. */
export function useContact(contactId: string) {
  const companyId = useCompanyId();
  return useQuery(contactDetailOptions(companyId, contactId));
}

export interface CustomerErasure {
  state: "ready" | "erasing" | "erased";
  date?: string;
  legal_hold: boolean;
  counts: { conversations: number; messages: number; calls: number; tasks: number };
}

export function useCustomerErasure(contactId: string, enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.contacts.erasure(companyId, contactId),
    queryFn: ({ signal }) => apiFetch<CustomerErasure>(`/v1/contacts/${contactId}/erase`, { companyId, signal }),
    enabled,
    retry: false,
    refetchInterval: ({ state }) => state.data?.state === "erasing" ? 10_000 : false,
  });
}

export function useEraseCustomer(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (confirmation: string) => apiFetch<CustomerErasure>(`/v1/contacts/${contactId}/erase`, {
      companyId, method: "POST", body: { confirmation },
    }),
    onSuccess: (erasure) => {
      queryClient.setQueryData(keys.contacts.erasure(companyId, contactId), erasure);
      void queryClient.invalidateQueries({ queryKey: [companyId] });
    },
  });
}

/**
 * Fold a saved contact back into the cached detail.
 *
 * PATCH and POST echo the stored COLUMNS and nothing computed — the derived
 * fields (`conversation_count`, `first_conversation_at`, the created/updated-by
 * names, the resolved clock) exist only in the GET handler. So the response is
 * a partial view of the detail, and writing it over the cache DROPS whatever it
 * does not mention.
 *
 * #505: that was a live #410 defect. Editing a name blanked the panel's
 * "Customer since March 2026 · 7 conversations" until something refetched,
 * because the merge listed five fields to carry forward and stopped there.
 * Spreading `existing` carries every derived field, including the ones added
 * after this was written — an explicit list is a thing to forget, and it was
 * forgotten once already.
 *
 * The saved columns still win, so the edit the user just made is what shows.
 */
export function mergeContactDetail(
  existing: ContactDetail | undefined,
  saved: Contact,
): ContactDetail {
  return {
    // Defaults for the case where nothing is cached yet.
    opted_out: existing?.opted_out ?? false,
    opt_out_source: existing?.opt_out_source ?? null,
    // #292: the write echoes the stored OVERRIDE, not the resolved clock.
    // Carrying the previous resolution forward beats blanking the line
    // mid-edit; a timezone change refetches it.
    timezone_resolved: existing?.timezone_resolved ?? "UTC",
    timezone_source: existing?.timezone_source ?? "company",
    local_hour: existing?.local_hour ?? 0,
    ...existing,
    ...saved,
  };
}

/** Puts what was saved on the customer's open conversation, so its header says it at once. */
function saveInConversations(queryClient: QueryClient, companyId: string, saved: Contact) {
  queryClient.setQueriesData<ConversationDetail>(
    { queryKey: keys.conversations.details(companyId) },
    (detail) => {
      if (detail?.contact.id !== saved.id) return detail;
      const { name, address, email, business_name, notes } = { ...detail.contact, ...saved };
      return { ...detail, contact: { ...detail.contact, name, address, email, business_name, notes } };
    },
  );
}

/** Lists that show a customer's name beside something else. */
function refreshNames(queryClient: QueryClient, companyId: string) {
  for (const queryKey of [
    keys.conversations.lists(companyId),
    keys.conversations.pinnedRoot(companyId),
    keys.tasks.lists(companyId),
    keys.tasks.details(companyId),
    keys.tasks.plannerWeeks(companyId),
    keys.forYou(companyId),
  ]) void queryClient.invalidateQueries({ queryKey });
}

export interface ContactCreateInput {
  phone_e164: string;
  name?: string;
  address?: string;
  notes?: string;
}

/** POST /v1/contacts — upsert on (company, phone); resurrects soft-deletes. */
export function useCreateContact() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ContactCreateInput) =>
      apiFetch<Contact>("/v1/contacts", {
        method: "POST",
        companyId,
        body: input,
      }),
    onSuccess: (contact) => {
      queryClient.setQueryData<ContactDetail>(
        keys.contacts.detail(companyId, contact.id),
        (existing) => mergeContactDetail(existing, contact),
      );
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
      invalidateDuplicates(queryClient, companyId);
    },
  });
}

export interface ContactPatch {
  name?: string | null;
  address?: string | null;
  notes?: string | null;
  /** What the notes were written over. What a colleague added since then stays. */
  notes_was?: string | null;
  /**
   * #292/D49: correct the area-code inference, or null to go back to
   * inferring — which is what you want after fixing a wrong NUMBER rather than
   * a customer who moved.
   */
  timezone?: string | null;
  /**
   * #228: this customer's own language, or null to follow the workspace's.
   * The null is the only way back to inheriting, so it has to be sendable:
   * omitting the key leaves the override in place.
   */
  locale?: Locale | null;
  /**
   * #291: answers to the workspace's own fields. Only the changed ones: the rest
   * stay as they are, also when a colleague changed them. An empty text clears one.
   */
  custom_fields?: Record<string, string>;
  /** §5 consent attestation — only literal true has meaning. */
  consent_attested?: true;
}

/** PATCH /v1/contacts/:id — inline edits + consent attestation (G6). */
export function useUpdateContact(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: ContactPatch) =>
      apiFetch<Contact>(`/v1/contacts/${contactId}`, {
        method: "PATCH",
        companyId,
        body: patch,
      }),
    onSuccess: (contact, patch) => {
      queryClient.setQueryData<ContactDetail>(
        keys.contacts.detail(companyId, contactId),
        (existing) => mergeContactDetail(existing, contact),
      );
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
      saveInConversations(queryClient, companyId, contact);
      if ("name" in patch) {
        // A rename can make a same-name pair or resolve one.
        invalidateDuplicates(queryClient, companyId);
        refreshNames(queryClient, companyId);
      }
      // #292: only the timezone changes what the server RESOLVES, and only it
      // is worth a round trip — an autosaved name would refetch the detail on
      // every keystroke pause for no change anyone can see.
      if ("timezone" in patch) {
        void queryClient.invalidateQueries({
          queryKey: keys.contacts.detail(companyId, contactId),
          refetchType: "active",
        });
      }
    },
  });
}

/** DELETE /v1/contacts/:id — soft delete (hides from lists only). */
export function useDeleteContact() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contactId: string) =>
      apiFetch<TrashTarget>(`/v1/contacts/${contactId}`, {
        method: "DELETE",
        companyId,
      }),
    onSuccess: (_target, contactId) => {
      queryClient.removeQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      });
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
      invalidateDuplicates(queryClient, companyId);
      void queryClient.invalidateQueries({ queryKey: [companyId, "trash"] });
    },
  });
}

/**
 * A file to import, and the person's answer to why those people may be texted.
 *
 * The attestation is a REQUIRED argument rather than something this layer
 * supplies, and that is the whole point. #226 made `consent_attested` mandatory
 * server-side and no client ever sent it, so every import 422'd against a field
 * the UI had no control for; the obvious repair — append `"true"` here — would
 * have been worse, because then the product asserts on the customer's behalf
 * that a few thousand strangers agreed to be texted. A basis nobody was asked
 * for is a manufactured one. So the caller must have collected a real answer,
 * and a caller that has not gets a server refusal rather than a silent yes.
 */
export interface ContactImportRequest {
  file: File | Blob;
  /** True only when a human ticked the attestation on this screen. */
  consentAttested: boolean;
  replaceExistingDetails?: boolean;
  /**
   * #248 round 3 — one answer per COLUMN of the attached file, complete.
   *
   * Same rule as the attestation and for the same reason: this layer never
   * writes one, and it never fills a gap. The server refuses a file whose
   * columns are not all accounted for, and round two's client answered that
   * refusal by echoing the server's own error sentence back — post, regex the
   * column names out of the 422, post again, 200, message delivered, no human
   * anywhere in it. There is nothing to echo now: the declaration is complete
   * or the request is refused, and the caller already has the file.
   */
  columns?: readonly ContactImportColumnDeclaration[];
  /**
   * The vCard door's half of the same rule: one answer per PROPERTY the cards
   * carry that the importer does not read. `CATEGORIES:DNC` and a `NOTE` saying
   * they asked us to stop are the only two places a .vcf can say do-not-text,
   * and that door had no gate at all.
   */
  properties?: readonly VCardPropertyDeclaration[];
}

/**
 * The multipart body both import doors post. Shared so the CSV route and the
 * vCard route cannot drift on the field name again — the drift is what #226
 * shipped, and it was invisible because the server-side gate had a test and
 * neither client did.
 */
export function importFormData({
  file,
  consentAttested,
  replaceExistingDetails,
  columns = [],
  properties = [],
}: ContactImportRequest): FormData {
  const formData = new FormData();
  formData.append("file", file);
  if (replaceExistingDetails) formData.append("replace_existing_details", "true");
  // Absent, not "false", when unattested: the server's gate is a strict
  // equality against the one passing value, so an omitted field and a false one
  // fail identically — and omitting keeps this function from ever writing an
  // answer the person did not give.
  if (consentAttested) {
    formData.append(CONTACT_IMPORT_CONSENT_FIELD, CONTACT_IMPORT_CONSENT_VALUE);
  }
  // Repeated once per column rather than joined, and printed by the SHARED
  // formatter rather than assembled here. Two reasons: a header may contain a
  // comma or a colon and `form.getAll` has no quoting rules to get wrong, and
  // the wire form puts the index first BECAUSE the index is the identity —
  // round two matched its field on a normalised header, so every header with no
  // ASCII alphanumerics collapsed to the same empty string and two columns
  // could not be told apart. A client that hand-rolled the string would be free
  // to get that order wrong.
  for (const column of columns) {
    formData.append(
      CONTACT_IMPORT_COLUMN_FIELD,
      formatContactImportColumn(column),
    );
  }
  for (const property of properties) {
    formData.append(
      CONTACT_IMPORT_VCARD_PROPERTY_FIELD,
      formatVCardProperty(property),
    );
  }
  return formData;
}

/**
 * POST /v1/contacts/import — CSV multipart (owner/admin). Returns
 * `{ imported, updated, skipped, errors }` for the G6 import summary.
 */
export function useImportContacts() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ContactImportRequest) =>
      apiFetch<ImportResult>("/v1/contacts/import", {
        method: "POST",
        companyId,
        formData: importFormData(request),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
      invalidateDuplicates(queryClient, companyId);
    },
  });
}

/** A link that saves every text, photo and call with one customer as a page. Days are "2026-12-25". */
export function useCustomerDocument(contactId: string) {
  const companyId = useCompanyId();
  const { locale } = useT();
  return useMutation({
    mutationFn: (period: { from?: string; to?: string }) =>
      apiFetch<{ url: string }>(`/v1/contacts/${contactId}/document`, {
        method: "POST",
        companyId,
        body: { ...period, lang: locale, save: true },
      }),
  });
}

/** POST /v1/contacts/:id/opt-out — manual opt-out (FCC revocation, §5). */
export function useOptOutContact() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contactId: string) =>
      apiFetch<OptOut>(`/v1/contacts/${contactId}/opt-out`, {
        method: "POST",
        companyId,
      }),
    onSuccess: (_optOut, contactId) => {
      queryClient.setQueryData<ContactDetail>(
        keys.contacts.detail(companyId, contactId),
        (existing) =>
          existing ? { ...existing, opted_out: true } : existing,
      );
      // List rows carry `opted_out` (G6 badge) — keep the table honest.
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
    },
  });
}

/** POST /v1/contacts/:id/opt-out/revoke — "Mark opted in again" (§5). */
export function useRevokeOptOut() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contactId: string) =>
      apiFetch<OptOut>(`/v1/contacts/${contactId}/opt-out/revoke`, {
        method: "POST",
        companyId,
      }),
    onSuccess: (_optOut, contactId) => {
      queryClient.setQueryData<ContactDetail>(
        keys.contacts.detail(companyId, contactId),
        (existing) =>
          existing ? { ...existing, opted_out: false } : existing,
      );
      // List rows carry `opted_out` (G6 badge) — keep the table honest.
      void queryClient.invalidateQueries({
        queryKey: keys.contacts.lists(companyId),
        refetchType: "active",
      });
    },
  });
}

/**
 * #246 — the likely duplicates in this workspace.
 *
 * Two signals the server can explain: the same name, or the same ten digits
 * reached by different prefix habits. Read on the contacts page rather than
 * behind its own route — somebody finds out they have duplicates by being
 * shown them, not by going looking.
 */
export interface DuplicatePair {
  contact_a: string;
  name_a: string | null;
  phone_a: string;
  contact_b: string;
  name_b: string | null;
  phone_b: string;
  reason: string;
}

/** A whole-workspace self-join, trusted for 10 minutes because every write that can make or resolve a pair invalidates it. */
export function useDuplicateContacts() {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.contacts.duplicates(companyId),
    queryFn: ({ signal }) =>
      apiFetch<Page<DuplicatePair>>("/v1/contacts/duplicates", {
        companyId,
        signal,
      }),
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
  });
}

/** Exported for the vCard importer, which upserts contacts like the CSV one. */
export function invalidateDuplicates(
  queryClient: QueryClient,
  companyId: string,
): void {
  void queryClient.invalidateQueries({
    queryKey: keys.contacts.duplicates(companyId),
    refetchType: "active",
  });
}

/** Merging and unmerging give conversations, calls, tasks and money another customer. */
function refreshCustomers(queryClient: QueryClient, companyId: string) {
  for (const about of ["contacts", "conversations", "calls", "tasks", "quotes", "payments", "for-you"]) {
    void queryClient.invalidateQueries({ queryKey: [companyId, about] });
  }
}

/**
 * #246 — POST /v1/contacts/:id/merge.
 *
 * Invalidates every contact query AND the conversation lists: a merge moves
 * whole threads onto a different contact, so a cached inbox would keep showing
 * them under a record that no longer owns them.
 */
export function useMergeContacts() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { fromContactId: string; intoContactId: string }) =>
      apiFetch<{
        merged: true;
        moved: number;
        closed: number;
        opted_out: boolean;
      }>(`/v1/contacts/${input.fromContactId}/merge`, {
        method: "POST",
        companyId,
        body: { into_contact_id: input.intoContactId },
      }),
    onSuccess: () => refreshCustomers(queryClient, companyId),
  });
}

/**
 * #291 — a contact's addresses.
 *
 * Each hook invalidates the contact DETAIL, because that is where the list
 * lives: they ride the contact rather than having their own read, so a panel
 * never paints the record and then the addresses a moment later.
 */
export interface ContactAddress {
  id: string;
  label: string | null;
  address: string;
  is_primary: boolean;
  created_at: string;
}

/**
 * #291 — one of a customer's other numbers.
 *
 * No `is_primary`: the contact's own `phone_e164` is the primary, and a second
 * flag for the same idea would let the two disagree.
 */
export interface ContactPhone {
  id: string;
  phone_e164: string;
  label: string | null;
  created_at: string;
  opted_out?: boolean;
  opt_out_source?: string | null;
}

export function useAddContactAddress(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      address: string;
      label?: string | null;
      is_primary?: boolean;
    }) =>
      apiFetch<{ data: ContactAddress }>(
        `/v1/contacts/${contactId}/addresses`,
        { method: "POST", companyId, body },
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      }),
  });
}

/**
 * #291 — a customer's other numbers.
 *
 * One row per request, like the addresses. The server refuses a number
 * somebody else already has, and its message names them: taking it would
 * silently redirect that customer's texts and calls onto this record.
 */
export function useAddContactPhone(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { phone_e164: string; label?: string | null }) =>
      apiFetch<{ data: ContactPhone }>(`/v1/contacts/${contactId}/phones`, {
        method: "POST",
        companyId,
        body,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      }),
  });
}

export function useRemoveContactPhone(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (phoneId: string) =>
      apiFetch<{ deleted: true }>(
        `/v1/contacts/${contactId}/phones/${phoneId}`,
        { method: "DELETE", companyId },
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      }),
  });
}

export function useMakePrimaryContactPhone(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (phoneId: string) => apiFetch<{ phone_e164: string }>(
      `/v1/contacts/${contactId}/phones/${phoneId}/make-primary`, { method: "POST", companyId },
    ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [companyId, "contacts"] }),
  });
}

export function useUpdateContactAddress(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      addressId: string;
      label?: string | null;
      address?: string;
      is_primary?: boolean;
    }) => {
      const { addressId, ...body } = input;
      return apiFetch<{ data: ContactAddress }>(
        `/v1/contacts/${contactId}/addresses/${addressId}`,
        { method: "PATCH", companyId, body },
      );
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      }),
  });
}

export function useRemoveContactAddress(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (addressId: string) =>
      apiFetch<null>(`/v1/contacts/${contactId}/addresses/${addressId}`, {
        method: "DELETE",
        companyId,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: keys.contacts.detail(companyId, contactId),
      }),
  });
}

/**
 * #246 / #695 - POST /v1/contacts/:id/unmerge: put the folded-in record back.
 *
 * The id is the RECORD THAT WAS FOLDED IN (`merged_from.id` on the survivor's
 * detail), not the survivor's. Restores that contact with its number, and what
 * was theirs goes back to them.
 */
export function useUnmergeContact() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mergedContactId: string) =>
      apiFetch<{ unmerged: true }>(`/v1/contacts/${mergedContactId}/unmerge`, {
        method: "POST",
        companyId,
      }),
    onSuccess: () => refreshCustomers(queryClient, companyId),
  });
}

/**
 * #695 - a contact's tags. POST by id or by name (create-on-attach, subject to
 * the workspace's tag lock), DELETE by id. The detail and every list refetch:
 * a tag shows on the row, in the filter result and on the page.
 */
export function useAddContactTag(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { tag_id: string } | { name: string }) =>
      apiFetch<ContactTag>(`/v1/contacts/${contactId}/tags`, {
        method: "POST",
        companyId,
        body: input,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [companyId, "contacts"] });
      void queryClient.invalidateQueries({ queryKey: keys.tags(companyId) });
    },
  });
}

export function useRemoveContactTag(contactId: string) {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tagId: string) =>
      apiFetch<undefined>(`/v1/contacts/${contactId}/tags/${tagId}`, {
        method: "DELETE",
        companyId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [companyId, "contacts"] });
    },
  });
}

/** POST /v1/contacts/bulk - what the server did, row by row. */
export type ContactBulkAction = "add_tag" | "remove_tag" | "delete";

export interface ContactBulkRequest {
  action: ContactBulkAction;
  ids: string[];
  tag_id?: string;
}

export interface ContactBulkResult {
  action: ContactBulkAction;
  matched: number;
  /** Only the rows that CHANGED; the undo of a tag action is the other tag action over these. */
  applied: { id: string; previous: Record<string, unknown> }[];
  failed: { id: string; reason: string }[];
}

export function useBulkContacts() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ContactBulkRequest) =>
      apiFetch<ContactBulkResult>("/v1/contacts/bulk", {
        method: "POST",
        companyId,
        body: request,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [companyId, "contacts"] });
    },
  });
}
