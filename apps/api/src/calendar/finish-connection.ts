import type { Env } from "../env";
import { getDb } from "../db";
import { reportHandledFailure } from "../observability/capture";
import { generateToken, hashToken } from "../public-links/tokens";
import { unwrap } from "../routes/core/http";
import { calendarCallbackUri, getCalendarProviderConfiguration } from "./config";
import { openCalendarCredential, sealCalendarCredential } from "./crypto";
import { exchangeGoogleAuthorizationCode, GoogleCalendarProvider } from "./providers/google";
import { exchangeMicrosoftAuthorizationCode, MicrosoftCalendarProvider } from "./providers/microsoft";
import type { CalendarOAuthTokens, CalendarProvider, CalendarProviderName } from "./providers/types";

const PROVIDER_TIMEOUT_MS = 10_000;

export type FinishedCalendarConnection =
  | "connected"
  | "failed"
  | "replacement_requires_disconnect"
  | "disconnect_in_progress";

interface OauthStateRow {
  company_id: string;
  user_id: string;
  provider: CalendarProviderName;
  verifier_ciphertext: string;
  verifier_iv: string;
  verifier_key_version: string;
  redirect_uri: string;
}

interface ConsumeStateResult {
  outcome: "consumed" | "invalid";
  state?: OauthStateRow;
}

interface DefaultCalendar {
  providerAccountId: string;
  providerAccountLabel: string;
  calendarId: string;
  calendarName: string;
  timeZone: string;
}

interface GoogleCalendarMetadata {
  id?: string;
  summary?: string;
  timeZone?: string;
}

interface MicrosoftCalendarMetadata {
  id?: string;
  name?: string;
  owner?: { name?: string; address?: string };
}

async function providerMetadata<T>(
  url: string,
  accessToken: string,
): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error("calendar provider metadata request failed");
  return (await response.json()) as T;
}

async function companyTimeZone(
  env: Env,
  companyId: string,
): Promise<string> {
  const rows = unwrap<{ timezone: string }[]>(
    await getDb(env)
      .from("companies")
      .select("timezone")
      .eq("id", companyId)
      .limit(1),
    "calendar company timezone",
  );
  const zone = rows[0]?.timezone?.trim();
  if (!zone) throw new Error("calendar company timezone is unavailable");
  return zone;
}

async function defaultCalendar(
  provider: CalendarProviderName,
  accessToken: string,
  fallbackTimeZone: string,
): Promise<DefaultCalendar> {
  if (provider === "google") {
    const calendar = await providerMetadata<GoogleCalendarMetadata>(
      "https://www.googleapis.com/calendar/v3/calendars/primary",
      accessToken,
    );
    if (!calendar.id?.trim()) {
      throw new Error("Google primary calendar did not include an id");
    }
    return {
      providerAccountId: calendar.id,
      providerAccountLabel: calendar.id,
      // `primary` follows the account's default calendar if Google rotates its
      // opaque id. The real id is retained above as the account identity.
      calendarId: "primary",
      calendarName: calendar.summary?.trim() || calendar.id,
      timeZone: calendar.timeZone?.trim() || fallbackTimeZone,
    };
  }

  const calendar = await providerMetadata<MicrosoftCalendarMetadata>(
    "https://graph.microsoft.com/v1.0/me/calendar?$select=id,name,owner",
    accessToken,
  );
  if (!calendar.id?.trim() || !calendar.name?.trim()) {
    throw new Error("Microsoft default calendar did not include an id and name");
  }
  const accountId = calendar.owner?.address?.trim() || calendar.id;
  return {
    providerAccountId: accountId,
    providerAccountLabel:
      calendar.owner?.name?.trim() || calendar.owner?.address?.trim() || calendar.name,
    calendarId: calendar.id,
    calendarName: calendar.name,
    // Graph's default-calendar resource does not return an IANA zone. The
    // workspace zone is the phase-one wall-clock contract.
    timeZone: fallbackTimeZone,
  };
}

async function exchangeCode(
  provider: CalendarProviderName,
  code: string,
  verifier: string,
  env: Env,
): Promise<CalendarOAuthTokens> {
  const configuration = getCalendarProviderConfiguration(env, provider);
  return provider === "google"
    ? exchangeGoogleAuthorizationCode(fetch, configuration.oauth, code, verifier)
    : exchangeMicrosoftAuthorizationCode(
        fetch,
        configuration.oauth,
        code,
        verifier,
        configuration.tenant,
      );
}

interface ProvisionalWebhook {
  client: CalendarProvider;
  clientStateHash: string;
  expiresAt: string;
  watch: Awaited<ReturnType<CalendarProvider["startWatch"]>>;
}

async function startProvisionalWebhook(input: {
  env: Env;
  provider: CalendarProviderName;
  accessToken: string;
  calendarId: string;
}): Promise<ProvisionalWebhook> {
  const providerClient: CalendarProvider = input.provider === "google"
    ? new GoogleCalendarProvider(fetch)
    : new MicrosoftCalendarProvider(fetch);
  const clientState = generateToken();
  const requestedExpiration = new Date(
    Date.now() + (input.provider === "google" ? 6 : 2) * 86_400_000,
  ).toISOString();
  const watch = await providerClient.startWatch({
    accessToken: input.accessToken,
    calendarId: input.calendarId,
    callbackUrl: `${input.env.API_ORIGIN}/calendar/webhooks/${input.provider}`,
    // Google uses this as the channel id. Graph assigns its own id, but the
    // provider-neutral interface still carries an idempotency identifier.
    subscriptionId: crypto.randomUUID(),
    clientState,
    expiration: requestedExpiration,
  });
  return {
    client: providerClient,
    clientStateHash: await hashToken(clientState),
    expiresAt: watch.expiration ?? requestedExpiration,
    watch,
  };
}

async function stopProvisionalWebhook(input: {
  accessToken: string;
  provider: CalendarProviderName;
  provisional: ProvisionalWebhook;
}): Promise<void> {
  // Google requires the resource id to stop a channel. If its malformed
  // success response omitted that id, there is no usable stop operation; the
  // unstored client-state still makes every delivery unauthenticated here.
  if (input.provider === "google" && !input.provisional.watch.resourceId) return;
  await input.provisional.client.stopWatch({
    accessToken: input.accessToken,
    subscriptionId: input.provisional.watch.subscriptionId,
    resourceId: input.provisional.watch.resourceId ?? undefined,
  });
}

/** Stops a watch no connection owns. Its notices are refused here either way. */
async function dropProvisionalWebhook(input: {
  env: Env;
  accessToken: string;
  provider: CalendarProviderName;
  provisional: ProvisionalWebhook;
}): Promise<void> {
  try {
    await stopProvisionalWebhook(input);
  } catch {
    void reportHandledFailure(
      input.env,
      "calendar-oauth-webhook-cleanup",
      new Error("Calendar OAuth provisional webhook cleanup failed"),
      { ids: { provider: input.provider } },
    );
  }
}

/**
 * Finish the connection this member started.
 *
 * The provider sends the browser back with a one-use state and a code. They only
 * count for the signed-in member who asked for them, in the workspace they asked
 * from, so nobody can finish a link another person began.
 */
export async function finishCalendarConnection(input: {
  env: Env;
  companyId: string;
  userId: string;
  provider: CalendarProviderName;
  state: string;
  code: string;
}): Promise<FinishedCalendarConnection> {
  const { env, companyId, userId, provider } = input;
  let provisional: ProvisionalWebhook | null = null;
  let provisionalAccessToken: string | null = null;
  let completionAttempted = false;
  try {
    const db = getDb(env);
    const consumed = unwrap<ConsumeStateResult>(
      await db.rpc("api_take_calendar_oauth_state", {
        p_company_id: companyId,
        p_user_id: userId,
        p_provider: provider,
        p_state_hash: await hashToken(input.state),
      }),
      "calendar OAuth state take",
    );
    const state = consumed.outcome === "consumed" ? consumed.state : undefined;
    if (!state || state.redirect_uri !== calendarCallbackUri(env, provider)) {
      return "failed";
    }

    const configuration = getCalendarProviderConfiguration(env, provider);
    const verifier = await openCalendarCredential(
      {
        ciphertext: state.verifier_ciphertext,
        iv: state.verifier_iv,
        keyVersion: state.verifier_key_version,
      },
      { companyId, userId, provider, purpose: "oauth_pkce_verifier" },
      configuration.keyring,
    );
    const tokens = await exchangeCode(provider, input.code, verifier, env);
    // A short-lived access token alone cannot power durable sync. Google may
    // omit refresh_token if prompt=consent is removed; treating that as a
    // successful connection would create a time-bomb that dies in an hour.
    if (!tokens.refreshToken) return "failed";

    const zone = await companyTimeZone(env, companyId);
    const calendar = await defaultCalendar(provider, tokens.accessToken, zone);
    const sealedRefreshToken = await sealCalendarCredential(
      tokens.refreshToken,
      { companyId, userId, provider, purpose: "refresh_token" },
      configuration.keyring,
    );

    // Establish the remote capability before replacing the currently working
    // connection. The one database RPC below then installs the watch and new
    // credential atomically; a failed provider call or transaction leaves the
    // old connection, its ICS fallback, and its outbox untouched.
    provisional = await startProvisionalWebhook({
      env,
      provider,
      accessToken: tokens.accessToken,
      calendarId: calendar.calendarId,
    });
    provisionalAccessToken = tokens.accessToken;

    completionAttempted = true;
    const completed = unwrap<{ outcome: string; connection_id?: string }>(
      await db.rpc("api_complete_calendar_connection", {
        p_company_id: companyId,
        p_user_id: userId,
        p_provider: provider,
        p_provider_account_id: calendar.providerAccountId,
        p_provider_account_label: calendar.providerAccountLabel,
        p_selected_calendar_id: calendar.calendarId,
        p_selected_calendar_name: calendar.calendarName,
        p_selected_calendar_timezone: calendar.timeZone,
        p_credential_ciphertext: sealedRefreshToken.ciphertext,
        p_credential_iv: sealedRefreshToken.iv,
        p_credential_key_version: sealedRefreshToken.keyVersion,
        p_provider_subscription_id: provisional.watch.subscriptionId,
        p_provider_resource_id: provisional.watch.resourceId,
        // The provider received the plaintext once. Postgres receives only
        // the digest used to authenticate later notifications.
        p_client_state_hash: provisional.clientStateHash,
        p_webhook_expires_at: provisional.expiresAt,
        p_sync_cursor: null,
      }),
      "calendar connection complete",
    );
    if (completed.outcome === "connected" && completed.connection_id) {
      return "connected";
    }
    await dropProvisionalWebhook({
      env,
      accessToken: provisionalAccessToken,
      provider,
      provisional,
    });
    return completed.outcome === "replacement_requires_disconnect" ||
        completed.outcome === "disconnect_in_progress"
      ? completed.outcome
      : "failed";
  } catch (error) {
    if (provisional && provisionalAccessToken && !completionAttempted) {
      await dropProvisionalWebhook({
        env,
        accessToken: provisionalAccessToken,
        provider,
        provisional,
      });
    }
    // Never log the state, verifier, authorization code, tokens, ciphertext, or
    // provider response. The class name is enough to group failures without
    // creating a second credential store in logs.
    void reportHandledFailure(
      env,
      "calendar-oauth-callback",
      new Error("Calendar OAuth callback failed"),
      { ids: { provider, errorType: error instanceof Error ? error.name : "UnknownError" } },
    );
    return "failed";
  }
}
