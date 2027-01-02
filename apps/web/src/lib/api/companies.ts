import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";
import { browserTimezone } from "@/lib/format/time";

import type {
  AutomaticTextSettings,
  CompanySettingKey,
  HoursException,
  Locale,
} from "@loonext/shared";

import { apiFetch } from "./client";
import { writeCompanyCookie } from "@/lib/company/cookie";

import { keys } from "./keys";
import { meCompanyQueryOptions } from "./me";
import type {
  AskedQuestion,
  BusinessHours,
  CompanyView,
  Country,
  WorkspaceClosure,
} from "./types";

/**
 * GET /v1/company — company + plan/subscription/period/cap + numbers + registration.
 *
 * The first load takes the view the hydrated /v1/me already carries (and joins
 * that request when it is still in flight), so boot reads the workspace once.
 * It asks /v1/company itself when /me left the view out, which is how MfaGate
 * still gets its error code, and on every refetch, because the settings saves
 * that invalidate this key need the server's answer rather than /me's copy.
 */
export function useCompany() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: keys.company(companyId),
    queryFn: async () => {
      if (queryClient.getQueryData(keys.company(companyId)) === undefined) {
        try {
          const me = await queryClient.query(
            meCompanyQueryOptions(queryClient, companyId),
          );
          if (me.company) return me.company;
        } catch {
          // /v1/company below answers with its own error.
        }
      }
      return apiFetch<CompanyView>("/v1/company", { companyId });
    },
    staleTime: 2 * 60_000,
  });
}

export interface SettingChoice {
  key: CompanySettingKey;
  value: unknown;
  default_value: unknown;
  /** Null when no settings change on record touched it. */
  chosen_by: string | null;
  chosen_at: string | null;
}

/** GET /v1/company/setting-choices (#749). Only people who can change settings may ask. */
export function useSettingChoices(enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.settingChoices(companyId),
    queryFn: () =>
      apiFetch<{ data: SettingChoice[] }>("/v1/company/setting-choices", { companyId }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export interface CreateCompanyInput {
  name: string;
  country: Country;
  requested_area_code: string;
  /** Choose-your-number: the specific number picked in onboarding (E.164); omitted = auto-assign. */
  chosen_number_e164?: string;
  /** CA only — US companies always have US texting enabled. */
  us_texting_enabled?: boolean;
  locale?: Locale;
  /**
   * #501: the code from the `?ref=` link this signup arrived through, if any.
   * Read from storage at the call site, never typed.
   */
  referral_code?: string;
  /**
   * #296: the marketing page this signup FIRST landed on, plus the referrer
   * host and any allow-listed campaign parameters. Read from storage at the
   * call site and re-sanitised server-side — never typed, never trusted.
   */
  first_touch?: {
    landing_path: string;
    referrer_host?: string;
    params: Record<string, string>;
  };
}

/**
 * POST /v1/companies — company-exempt (the creator has no company yet).
 * Creates company + owner membership + pre-seeded tags + prefs atomically.
 * Onboarding activates the new company via the provider after `me` refetch.
 */
export function useCreateCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCompanyInput) => {
      const reportedZone = browserTimezone();
      const timezone = reportedZone === "+00:00" ? "UTC" : reportedZone;
      // A nonzero offset cannot identify the workspace's daylight saving rules.
      const body = timezone === "UTC" || timezone?.includes("/")
        ? { ...input, timezone }
        : input;
      return apiFetch<CompanyView>("/v1/companies", { method: "POST", body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.me });
    },
  });
}

export interface CompanyPatch extends Partial<AutomaticTextSettings> {
  name?: string;
  /** D15: workspace IANA timezone (O/A, validated server-side). */
  timezone?: string;
  /** #228 (O/A): the language automated texts go out in. Cannot be cleared:
   *  a workspace with no language is not a state a send path can resolve. */
  locale?: Locale;
  /** Owner-only: number, or null to remove the cap (SPEC §2). */
  overage_cap_multiplier?: number | null;
  /** FEATURE-GAPS Step 1 — after-hours away reply (O/A). */
  business_hours?: BusinessHours;
  /** #232: null clears the choice back to the oldest active number. */
  widget_number_id?: string | null;
  away_enabled?: boolean;
  away_message?: string | null;
  /** #481: what a departing owner's customers are told, in their own words.
   *  `null` turns the off-ramp off. Owner-only, and writing it IS the opt-in. */
  offramp_message?: string | null;
  /** #414: whether a reply of URGENT wakes the whole crew. */
  emergency_keyword_enabled?: boolean;
  /** #553: whether we TEXT BACK, separately from whether we notice at all. */
  emergency_reply_enabled?: boolean;
  /** #460: the workspace's own emergency words. `null` restores the product
   *  list; omit the key entirely to leave it alone. */
  emergency_keywords?: string[] | null;
  /** #460: the workspace's own emergency reply. `null` restores the default. */
  emergency_message?: string | null;
  /** #388: chase a lead nobody has answered, and whether that chase ends up
   *  waking the whole crew (O/A). */
  lead_chase_enabled?: boolean;
  lead_chase_crew_enabled?: boolean;
  push_include_content?: boolean;
  /** #402: dates that override the weekly business-hours loop. */
  business_hours_exceptions?: HoursException[];
  /** FEATURE-GAPS voice wave — missed-call text-back (O/A). */
  mctb_enabled?: boolean;
  mctb_message?: string | null;
  /** D301 (O/A): ask somebody new the owner's questions. Null asks the product's own. */
  front_desk_enabled?: boolean;
  front_desk_questions?: AskedQuestion[] | null;
  /** #393 (O/A): sign the first outbound message to a contact with the business
   *  name. The suffix itself is server-derived and read-only. */
  first_message_identification?: boolean;
  /** #225: the quiet-hours confirmation prompt (admin-only). */
  quiet_hours_confirm_enabled?: boolean;
  /** #298 (O/A): restrict tag CREATION to the set that already exists. */
  tags_locked?: boolean;
  /** D377, owner only: name each person's reply time and rating in For you. */
  response_stats_per_member?: boolean;
  /** D43 Calls v2 (O/A): voicemail greeting (null = spoken default),
   *  screening routing, CNAM display name (<=15 alnum+space; #193: null =
   *  default to the company name, never "no listing"), inbound caller-name
   *  lookup. */
  voicemail_greeting?: string | null;
  voicemail_greeting_id?: string | null;
  /** #278 (O/A): what a call does outside hours, and which recording says so. */
  after_hours_calls?: "ring_everyone" | "on_call_only" | "voicemail";
  after_hours_greeting_id?: string | null;
  /** #278 (O/A): how the phones ring, and for how long. */
  ring_strategy?: "all" | "in_turn";
  ring_seconds?: number;
  call_screening?: "off" | "flag" | "divert";
  cnam_display_name?: string | null;
  caller_id_lookup?: boolean;
}

/** PATCH /v1/company — workspace name (O/A) + overage cap (owner). */
export function useUpdateCompany() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: CompanyPatch) =>
      apiFetch<Omit<CompanyView, "numbers" | "registration">>("/v1/company", {
        method: "PATCH",
        companyId,
        body: patch,
      }),
    onSuccess: (updated, patch) => {
      queryClient.setQueryData<CompanyView>(
        keys.company(companyId),
        (company) => (company ? { ...company, ...updated } : company),
      );
      if ("voicemail_greeting_id" in patch || "after_hours_greeting_id" in patch) {
        // Each greeting says whether callers hear it.
        void queryClient.invalidateQueries({ queryKey: keys.voicemailGreetings(companyId) });
      }
      void queryClient.invalidateQueries({ queryKey: keys.settingChoices(companyId) });
      if ("response_stats_per_member" in patch) {
        void queryClient.invalidateQueries({ queryKey: keys.responseTimes(companyId) });
        void queryClient.invalidateQueries({ queryKey: keys.satisfactions(companyId) });
      }
      if (updated.name !== undefined) {
        // The sidebar company block reads /v1/me.
        void queryClient.invalidateQueries({ queryKey: keys.me });
      }
      if ("overage_cap_multiplier" in updated) {
        void queryClient.invalidateQueries({
          queryKey: keys.usage(companyId),
          refetchType: "active",
        });
      }
    },
  });
}

/**
 * DELETE /v1/company (#341 / D48) — close the workspace.
 *
 * Owner only. Access ends immediately; the erasure runs after the window in
 * the response's `purge_after`, and `useReopenWorkspace` undoes it until then.
 */
export function useCloseWorkspace() {
  const companyId = useCompanyId();
  return useMutation({
    // #537 audit: `code` is the confirmation the server asks for before a business
    // account ends. Sent only on a retry — the first attempt is what tells us which
    // of the two proofs it wants.
    mutationFn: (code?: string) =>
      apiFetch<WorkspaceClosure>("/v1/company", {
        method: "DELETE",
        companyId,
        body: code === undefined ? undefined : { confirmation_code: code },
      }),
  });
}

/** POST /v1/company/reopen: undo a closure and make that workspace the active one. */
export function useReopenWorkspace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (companyId: string) =>
      apiFetch<{ plan_running: boolean }>("/v1/company/reopen", { method: "POST", companyId }),
    onSuccess: async (_, companyId) => {
      writeCompanyCookie(companyId);
      // The app sends somebody without a workspace to setup, so it must not see the old list.
      await queryClient.invalidateQueries({ queryKey: keys.me, refetchType: "all" });
    },
  });
}

/**
 * #232 — the key the embed snippet carries.
 *
 * Its own query rather than a field on `useCompany`, mirroring the API: the
 * company view is fetched by every member at startup and this is only wanted by
 * the one person installing a widget.
 */
export function useWidgetKey(enabled: boolean) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [...keys.company(companyId), "widget-key"],
    queryFn: () =>
      apiFetch<{ widget_key: string }>("/v1/company/widget-key", { companyId }),
    enabled,
  });
}

/**
 * Replace it, invalidating every embed of the old one.
 *
 * The response carries the new key and is written straight into the cache: the
 * one thing somebody must do immediately after rotating is paste the new
 * snippet, and a refetch could race the write and show them the old one.
 */
export function useRotateWidgetKey() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ widget_key: string }>("/v1/company/widget-key/rotate", {
        method: "POST",
        companyId,
      }),
    onSuccess: (next) => {
      queryClient.setQueryData([...keys.company(companyId), "widget-key"], next);
    },
  });
}
