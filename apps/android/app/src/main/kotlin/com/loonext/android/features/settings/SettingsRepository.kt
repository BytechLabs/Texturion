package com.loonext.android.features.settings

import com.loonext.android.core.net.apiUrl
import com.loonext.android.core.net.pathSegment
import com.loonext.android.core.roles.SelfDowngrade
import com.loonext.android.BuildConfig
import com.loonext.android.core.auth.awaitText
import com.loonext.android.core.diag.RecentErrors
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.AcceptedInvite
import com.loonext.android.core.model.BillingModules
import com.loonext.android.core.model.ChangePlanResult
import com.loonext.android.core.model.CheckoutConfirmation
import com.loonext.android.core.model.CheckoutPage
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.CreatedCompany
import com.loonext.android.core.model.HeldNumbers
import com.loonext.android.core.model.HostedUrl
import com.loonext.android.core.model.PrepayOffer
import com.loonext.android.core.model.SettingChoices
import com.loonext.android.core.model.Invite
import com.loonext.android.core.model.ReinstateResult
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberHoldings
import com.loonext.android.core.model.MemberNumberAccess
import com.loonext.android.core.model.NewcomerNumbers
import com.loonext.android.core.model.NumberAccessExplanation
import com.loonext.android.core.model.Page
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.Usage
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.model.OnCallShiftBody
import com.loonext.android.core.model.OnCallShiftCreated
import com.loonext.android.core.model.OnCallShiftsResponse
import com.loonext.android.core.model.ContactFieldDef
import com.loonext.android.core.model.ContactFieldsBody
import com.loonext.android.core.model.ContactFieldsResponse
import com.loonext.android.core.model.ReminderRule
import com.loonext.android.core.model.ReminderRulesBody
import com.loonext.android.core.model.ReminderRulesResponse
import com.loonext.android.core.model.ReminderRulesSaved
import com.loonext.android.core.model.ApiKey
import com.loonext.android.core.model.ApiKeyList
import com.loonext.android.core.model.CreateApiKeyBody
import com.loonext.android.core.model.MintedApiKey
import com.loonext.android.core.model.CreateWebhookEndpointBody
import com.loonext.android.core.model.MintedWebhookSecret
import com.loonext.android.core.model.SupportReceipt
import com.loonext.android.core.model.UpdateWebhookEndpointBody
import com.loonext.android.core.model.WebhookDeliveryList
import com.loonext.android.core.model.WebhookEndpointEnvelope
import com.loonext.android.core.model.WebhookEndpointList
import com.loonext.android.core.model.WebhookTestResult
import com.loonext.android.core.model.WidgetKey
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** One document part for the multipart PUT upload routes. */
class DocumentUpload(
    val fieldName: String,
    val fileName: String,
    val mimeType: String,
    val bytes: ByteArray,
)

/**
 * All /v1 settings/billing/numbers endpoints (#157). Request shapes verified
 * against apps/api/src/routes/{companies,team,numbers,available-numbers,
 * billing,usage,porting,text-enablement,registration,notifications}.ts.
 *
 * Company PATCH bodies are hand-built [JsonObject]s so an explicit `null`
 * (clear this message) survives serialization — a data class with
 * `explicitNulls = false` would silently drop it.
 */
class SettingsRepository(
    private val api: ApiClient,
    private val baseUrl: String = BuildConfig.API_URL,
) {
    // -- company ------------------------------------------------------------

    suspend fun company(companyId: String): CompanyView =
        api.get("/v1/company", companyId = companyId)

    /**
     * #490: the calls that reached a line which could not take them. Asked only
     * when the subscription is not active — it is an aggregate over the busiest
     * table in the product, and a paying workspace must never pay for a
     * question it is not asking.
     */
    suspend fun missedWhileOff(companyId: String): MissedWhileOff =
        api.get("/v1/billing/missed-while-off", companyId = companyId)

    /** #749: attributed settings off their default, with who chose them (settings.manage). */
    suspend fun settingChoices(companyId: String): SettingChoices =
        api.get("/v1/company/setting-choices", companyId = companyId)

    /** PATCH /v1/company — returns the updated scalar columns as a view. */
    suspend fun updateCompany(companyId: String, patch: JsonObject): CompanyView =
        api.patch("/v1/company", patch, companyId = companyId)

    /** Writes to us, and answers with the address our reply goes to. */
    suspend fun sendSupportMessage(companyId: String, message: String, about: String?): String {
        val body = buildJsonObject {
            put("message", message)
            if (about != null) put("about", about)
            put("platform", "android")
            put("app_version", BuildConfig.VERSION_NAME)
            putJsonArray("recent_errors") { RecentErrors.recentLines().forEach { add(it) } }
        }
        return api.post<SupportReceipt, JsonObject>("/v1/support", body, companyId = companyId).reply_to
    }

    // -- #232 website widget -------------------------------------------------

    /**
     * The workspace's widget key, asked for only when somebody opens the card.
     *
     * Deliberately NOT on the company view every member loads at startup: the
     * key is the credential in the embed, and asking for it is the act of
     * installing a widget rather than the act of opening the app.
     */
    suspend fun widgetKey(companyId: String): WidgetKey =
        api.get("/v1/company/widget-key", companyId = companyId)

    /** Replace the key. Every embed carrying the old one stops working. */
    suspend fun rotateWidgetKey(companyId: String): WidgetKey =
        api.post("/v1/company/widget-key/rotate", companyId = companyId)

    // -- #237 appointment reminders -----------------------------------------

    /**
     * The workspace's reminder rules, plus the two it would get if it asked.
     *
     * `suggested` is offered, never applied: no workspace sends reminders until
     * somebody turns them on, because seeding them would start texting a live
     * customer base automatically.
     */
    // -- #244 on call -------------------------------------------------------

    /** Live and upcoming shifts. A finished one is history. */
    suspend fun onCallShifts(companyId: String): OnCallShiftsResponse =
        api.get("/v1/on-call", companyId = companyId)

    suspend fun createOnCallShift(
        companyId: String,
        body: OnCallShiftBody,
    ): OnCallShiftCreated = api.post("/v1/on-call", body = body, companyId = companyId)

    suspend fun endOnCallShift(companyId: String, id: String) {
        api.delete("/v1/on-call/${pathSegment(id)}", companyId = companyId)
    }

    // -- #243 API keys -------------------------------------------------------

    /**
     * Every key this workspace holds, live and switched off, plus the cap.
     *
     * Revoked keys are listed too: "what did we turn off, and when" is a
     * question somebody asks after an incident, and a list that hides them
     * cannot answer it.
     */
    suspend fun apiKeys(companyId: String): ApiKeyList =
        api.get("/v1/api-keys", companyId = companyId)

    /** Create one. The ONLY response that carries the token. */
    suspend fun createApiKey(
        companyId: String,
        body: CreateApiKeyBody,
    ): MintedApiKey = api.post("/v1/api-keys", body = body, companyId = companyId)

    /** Revoke. A stamp on the server, not a delete. */
    suspend fun revokeApiKey(companyId: String, id: String) {
        api.delete("/v1/api-keys/${pathSegment(id)}", companyId = companyId)
    }

    // -- #243 connections (outbound webhooks) -------------------------------

    /**
     * Every endpoint this workspace points at, and the cap.
     *
     * The cap rides along on the list rather than being a constant here,
     * because the screen has to say "you have reached the limit of ten" and a
     * number written twice is a number that disagrees with itself the day it
     * changes.
     */
    suspend fun webhookEndpoints(companyId: String): WebhookEndpointList =
        api.get("/v1/webhooks", companyId = companyId)

    /** Create one. The ONLY response that carries the signing key. */
    suspend fun createWebhookEndpoint(
        companyId: String,
        body: CreateWebhookEndpointBody,
    ): MintedWebhookSecret =
        api.post("/v1/webhooks", body = body, companyId = companyId)

    suspend fun updateWebhookEndpoint(
        companyId: String,
        id: String,
        body: UpdateWebhookEndpointBody,
    ): WebhookEndpointEnvelope =
        api.patch("/v1/webhooks/${pathSegment(id)}", body = body, companyId = companyId)

    suspend fun deleteWebhookEndpoint(companyId: String, id: String) {
        api.delete("/v1/webhooks/${pathSegment(id)}", companyId = companyId)
    }

    /** The other response that carries a signing key, and the last one. */
    suspend fun rotateWebhookSecret(
        companyId: String,
        id: String,
    ): MintedWebhookSecret =
        api.post("/v1/webhooks/${pathSegment(id)}/secret", companyId = companyId)

    /**
     * Send a signed ping and relay what came back.
     *
     * Never throws for a refusal: the route answers 200 with `ok: false`,
     * because the person pressed the button to find out and a refused ping is
     * the button working.
     */
    suspend fun testWebhookEndpoint(
        companyId: String,
        id: String,
    ): WebhookTestResult =
        api.post("/v1/webhooks/${pathSegment(id)}/test", companyId = companyId)

    suspend fun webhookDeliveries(
        companyId: String,
        id: String,
    ): WebhookDeliveryList =
        api.get("/v1/webhooks/${pathSegment(id)}/deliveries", companyId = companyId)

    suspend fun reminderRules(companyId: String): ReminderRulesResponse =
        api.get("/v1/appointment-reminders", companyId = companyId)

    /**
     * Replace the whole set. Not per-rule saves — there are at most two, they
     * are edited together, and an empty list is how reminders are turned off.
     */
    suspend fun saveReminderRules(
        companyId: String,
        rules: List<ReminderRule>,
    ): ReminderRulesSaved = api.put(
        "/v1/appointment-reminders",
        body = ReminderRulesBody(rules),
        companyId = companyId,
    )

    /** #291: the fields this workspace defined for its own trade. */
    suspend fun contactFields(companyId: String): ContactFieldsResponse =
        api.get("/v1/contact-fields", companyId = companyId)

    /**
     * Replace the whole set. Not per-field saves — there are at most ten, they
     * are ordered relative to each other, and the order in the list IS the
     * order they appear on every contact.
     */
    suspend fun saveContactFields(
        companyId: String,
        fields: List<ContactFieldDef>,
    ): ContactFieldsResponse = api.put(
        "/v1/contact-fields",
        body = ContactFieldsBody(fields),
        companyId = companyId,
    )

    /**
     * #386: re-open your own bounced address after fixing it. Company-exempt
     * server-side — an address belongs to a person, not to a workspace.
     */
    suspend fun retryOwnEmail(): JsonObject = api.post("/v1/me/email/retry")

    suspend fun usage(companyId: String, locale: String? = null): Usage =
        api.get("/v1/usage", query = mapOf("lang" to locale), companyId = companyId)

    /**
     * #595: ask for this workspace's metered usage over a period, as a file.
     *
     * [from] and [to] are ISO-8601 INSTANTS, not days — the caller resolves a
     * picked day to the start or the end of it, so that a period named "the 1st
     * to the 30th" includes the 30th. `from` is required by the route: an
     * absent start would mean "since the beginning", which is a different
     * document.
     *
     * Gated server-side on `billing.manage` rather than `contacts.bulk`; the
     * file holds counts and no customer data.
     */
    suspend fun startUsageExport(
        companyId: String,
        from: String,
        to: String?,
    ): ExportStarted =
        api.post(
            "/v1/exports/usage",
            buildJsonObject {
                put("from", from)
                if (to != null) put("to", to)
            },
            companyId = companyId,
        )

    /** Asks for a copy of the whole workspace. */
    suspend fun startWorkspaceExport(companyId: String): ExportStarted =
        api.post("/v1/exports", companyId = companyId)

    /**
     * The recent exports of one [kind], newest first. The server leaves out a kind this person
     * may not have, so there is no role check here. The links of a workspace's copy work only
     * from [exportWithLinks].
     */
    suspend fun dataExports(companyId: String, kind: String): Page<DataExport> =
        api.get("/v1/exports", query = mapOf("kind" to kind), companyId = companyId)

    /** One export, with links that download it. */
    suspend fun exportWithLinks(companyId: String, id: String): DataExport =
        api.get("/v1/exports/${pathSegment(id)}", companyId = companyId)

    // -- audit log ----------------------------------------------------------

    suspend fun auditLog(
        companyId: String,
        filters: Map<String, String?>,
        cursor: String? = null,
    ): Page<AuditEntry> =
        api.get("/v1/audit-log", query = filters + ("cursor" to cursor), companyId = companyId)

    suspend fun auditLogCsv(companyId: String, filters: Map<String, String?>): String =
        api.raw("GET", "/v1/audit-log", query = filters + ("format" to "csv"), companyId = companyId)

    // -- team ---------------------------------------------------------------

    suspend fun members(companyId: String): Page<Member> =
        api.get("/v1/members", companyId = companyId)

    /**
     * #348: what one member reaches on every number, and which rule decided it.
     * Owner/admin only — it answers for ANOTHER person, which is a management
     * question rather than something a member may ask about themselves.
     */
    suspend fun memberNumberAccess(companyId: String, userId: String): MemberNumberAccess =
        api.get("/v1/numbers/access/explain/${pathSegment(userId)}", companyId = companyId)

    /** D237: what somebody joining in [role] would reach, before anything is chosen for them. */
    suspend fun newcomerNumbers(companyId: String, role: String): List<NumberAccessExplanation> =
        api.get<NewcomerNumbers>("/v1/numbers/access/newcomer", query = mapOf("role" to role), companyId = companyId).numbers

    suspend fun setMemberNumber(companyId: String, userId: String, numberId: String, level: String) {
        api.put<JsonObject, Map<String, String>>(
            "/v1/numbers/${pathSegment(numberId)}/access/people/${pathSegment(userId)}", mapOf("level" to level), companyId = companyId,
        )
    }

    /**
     * #286: what I reach, and why — INCLUDING the numbers I do not.
     *
     * The member-facing twin of the route above. It takes no user id: the
     * session decides who is asking, so there is nobody to be protected from,
     * which is why every role may call it.
     */
    suspend fun myNumberAccess(companyId: String): MemberNumberAccess =
        api.get("/v1/numbers/access/me", companyId = companyId)

    /**
     * #538: [confirmLosingAccess] travels only when somebody is giving up their
     * OWN access, having been shown what that costs. The server refuses a
     * self-downgrade without it, so this is the evidence the warning was seen —
     * not a flag to set by default.
     */
    suspend fun setMemberRole(
        companyId: String,
        memberId: String,
        role: String,
        confirmLosingAccess: Boolean = false,
        handOver: HandOver? = null,
    ): Member =
        api.patch(
            "/v1/members/${pathSegment(memberId)}",
            buildJsonObject {
                put("role", role)
                if (confirmLosingAccess) put(SelfDowngrade.ACK, true)
                if (handOver != null) put("reassign_to", handOver.to)
            },
            companyId,
        )

    suspend fun memberHoldings(companyId: String, memberId: String): MemberHoldings =
        api.get("/v1/members/${pathSegment(memberId)}/holdings", companyId = companyId)

    /** [takesOver] gets their open work. Null leaves it unassigned. */
    suspend fun removeMember(companyId: String, memberId: String, takesOver: String?) {
        api.delete("/v1/members/${pathSegment(memberId)}", companyId, mapOf("reassign_to" to takesOver))
    }

    /**
     * #406: leave this workspace yourself. Every membership action used to be
     * something done TO a member and never BY one, so a tech who quit on Friday
     * still had the customer list on Monday.
     */
    suspend fun leaveWorkspace(companyId: String) {
        api.delete("/v1/members/me", companyId = companyId)
    }

    /** Owner only. [code] is the #537 confirmation, sent once the server has asked for it. */
    suspend fun closeWorkspace(companyId: String, code: String?) {
        api.raw(
            "DELETE",
            "/v1/company",
            body = code?.let { buildJsonObject { put("confirmation_code", it) }.toString() },
            companyId = companyId,
        )
    }

    /** Owner only, until the workspace is erased. */
    suspend fun reopenWorkspace(companyId: String): ReopenedWorkspace =
        api.post("/v1/company/reopen", companyId = companyId)

    // -- two-factor (#314) --------------------------------------------------
    //
    // Enrolment itself is SupabaseAuth's (GoTrue directly, the D8 boundary).
    // These are the parts Supabase does not give us.

    suspend fun mfa(): MfaState = api.get("/v1/mfa")

    /**
     * Before a second step is added: returns once this sign-in proved who is asking.
     * The answer is a refusal until then, and the app asks for what it names (`ProofDesk`).
     */
    suspend fun proveBeforeChange(companyId: String?) {
        api.raw("POST", "/v1/mfa/proof", body = "{}", companyId = companyId)
    }

    /** Turns two-factor off, however many ways of doing it there are. Takes the same proof. */
    suspend fun turnOffTwoFactor(companyId: String) {
        api.delete("/v1/mfa", companyId = companyId)
    }

    /** Issue a fresh set. The plaintext comes back once and never again. */
    suspend fun issueRecoveryCodes(companyId: String?): RecoveryCodes =
        api.post("/v1/mfa/recovery-codes", companyId = companyId)

    /**
     * Burn a code. This REMOVES the factor rather than elevating the session —
     * the loud path, deliberately: a code that granted aal2 would turn a
     * stolen password plus a stolen printout into a silent full bypass.
     */
    suspend fun recoverWithCode(code: String): JsonObject =
        api.post("/v1/mfa/recover", buildJsonObject { put("code", code) })

    /** Owner only. `graceDays` is ignored once a deadline already exists. */
    suspend fun setWorkspaceMfa(
        companyId: String,
        required: Boolean,
        graceDays: Int = 14,
        /** The #537 confirmation, read by the server only when this turns the requirement off. */
        code: String? = null,
    ): WorkspaceMfa =
        api.put(
            "/v1/company/mfa",
            buildJsonObject {
                put("required", required)
                put("grace_days", graceDays)
                if (code != null) put("confirmation_code", code)
            },
            companyId = companyId,
        )

    // -- calendar feed (#245) -----------------------------------------------
    //
    // Every call here acts on the CALLER's own feed, which is why none of them
    // takes an id: the server has no route that reaches somebody else's, and
    // that absence is deliberate (routes/calendar.ts). A URL that reads one
    // person's schedule is a bearer token they will paste into a third-party
    // app; handing one member another member's is a different feature with a
    // different consent question.

    /** Live or not, and when a calendar app last polled it. Never the URL. */
    suspend fun calendarFeed(companyId: String): CalendarFeedStatus =
        api.get("/v1/calendar/feed", companyId = companyId)

    /**
     * Mint, REPLACING whatever was there. The only response that carries the URL.
     *
     * POST rather than GET, and rotating rather than returning the existing one,
     * because the plaintext is never stored — so "show me my link again" is not
     * a question this can answer, and the card has to say so before somebody
     * dismisses the panel expecting to find it later.
     */
    suspend fun createCalendarFeed(companyId: String): MintedCalendarFeed =
        api.post("/v1/calendar/feed", companyId = companyId)

    /**
     * Stop the current URL working, without issuing another.
     *
     * The 200 carries `{ revoked: boolean }` and this drops it, deliberately:
     * revoking a feed that was already revoked is the same outcome the caller
     * wanted, and the screen re-reads the status either way rather than
     * narrating which of the two happened.
     */
    suspend fun revokeCalendarFeed(companyId: String) {
        api.delete("/v1/calendar/feed", companyId = companyId)
    }

    // -- ownership (#332) ---------------------------------------------------
    //
    // Five writes, one read, and the read is the only thing that decides what
    // any of the buttons look like — see the `can_*` booleans on [Ownership].

    suspend fun ownership(companyId: String): Ownership =
        api.get("/v1/company/ownership", companyId = companyId)

    /** Name the one person who may later claim ownership; null clears it. */
    suspend fun setBackupOwner(companyId: String, memberId: String?): Ownership =
        api.post(
            "/v1/company/ownership/backup",
            // An explicit null, not an omitted key: "nobody" is the answer
            // that CLEARS the nomination, and a dropped key would read as
            // "leave it as it was".
            buildJsonObject {
                put("member_id", memberId?.let { JsonPrimitive(it) } ?: JsonNull)
            },
            companyId = companyId,
        )

    /**
     * Offer ownership. Nothing moves until the recipient accepts.
     *
     * `code` is the confirmation from an authenticator or an email (#537). Sent only
     * on a retry — the first attempt is what tells us which of the two the server
     * wants, and asking for a code nobody has been asked for yet is noise.
     */
    suspend fun offerOwnership(
        companyId: String,
        memberId: String,
        code: String? = null,
    ): Ownership =
        api.post(
            "/v1/company/ownership/offer",
            buildJsonObject {
                put("member_id", memberId)
                if (code != null) put("confirmation_code", code)
            },
            companyId = companyId,
        )

    /** The named backup asks to take over. Starts the owner's veto window. */
    suspend fun claimOwnership(companyId: String, code: String? = null): Ownership =
        api.post(
            "/v1/company/ownership/claim",
            buildJsonObject { if (code != null) put("confirmation_code", code) },
            companyId = companyId,
        )

    /** Accept an offer, or complete a claim whose waiting period is over. */
    suspend fun acceptOwnership(companyId: String, code: String? = null): Ownership =
        api.post(
            "/v1/company/ownership/accept",
            buildJsonObject { if (code != null) put("confirmation_code", code) },
            companyId = companyId,
        )

    /**
     * Ask for a confirmation code by email (#537).
     *
     * Only for somebody with no authenticator. The answer is always "sent" whether
     * or not it was, so nothing here can be used to find out who holds an account.
     */
    suspend fun requestHandoverCode(companyId: String, action: String) {
        api.post<JsonObject, JsonObject>(
            "/v1/company/ownership/confirm-code",
            buildJsonObject { put("action", action) },
            companyId = companyId,
        )
    }

    /** Proves [action] for this sign-in, for a request that carries no code of its own. */
    suspend fun confirmAction(companyId: String, action: String, code: String) {
        api.post<JsonObject, JsonObject>(
            "/v1/company/ownership/confirm",
            buildJsonObject {
                put("action", action)
                put("code", code)
            },
            companyId = companyId,
        )
    }

    /** The owner's veto and the recipient's decline are the same call. */
    suspend fun cancelOwnershipTransfer(companyId: String): Ownership =
        api.post("/v1/company/ownership/cancel", companyId = companyId)

    // -- signed-in devices (#236) -------------------------------------------

    /**
     * The two SELF routes are company-EXEMPT, and that is not an oversight to
     * tidy up: somebody who has just been removed from their only workspace
     * must still be able to sign their old phone out.
     */
    suspend fun mySessions(): Page<DeviceSession> = api.get("/v1/sessions")

    /** Sign one device out, which may be several sign-ins. */
    suspend fun revokeMySessions(sessionIds: List<String>) {
        for (id in sessionIds) {
            try {
                api.post<SessionRevokeResult, JsonObject>("/v1/sessions/revoke", buildJsonObject { put("session_id", id) })
            } catch (cause: ApiException) {
                // Already gone is what was asked for.
                if (cause.code != ApiErrorCode.NOT_FOUND) throw cause
            }
        }
    }

    /**
     * Sign out everywhere EXCEPT this phone. There is deliberately no "and
     * this one too" — that is the sign-out button, and offering it here would
     * end the session that is reading the result.
     */
    suspend fun revokeMyOtherSessions(): SessionRevokeResult =
        api.post("/v1/sessions/revoke", buildJsonObject { put("others", true) })

    /**
     * Sign THIS phone out server-side, which is what the sign-out button forgot.
     *
     * `SupabaseAuth.signOut` ends the GoTrue session and nothing else, so
     * `user_sessions.revoked_at` stayed null and the softphone credential was
     * never swept — and since authorization is `revoked_at is null`, a captured
     * access token kept working for the rest of its life after somebody pressed
     * Sign out. Called from RootViewModel BEFORE the local clear, while the bearer
     * still works, in the same slot the push-token delete already occupies.
     *
     * The comment above about there being deliberately no "and this one too" is
     * about the DEVICES LIST, where ending the session that is reading the result
     * makes for a bad screen. It was never meant to mean the operation should not
     * exist.
     */
    suspend fun revokeThisSession(): SessionRevokeResult =
        api.post("/v1/sessions/revoke", buildJsonObject { put("self", true) })

    suspend fun workspaceSessions(companyId: String): Page<WorkspaceSession> =
        api.get("/v1/members/sessions", companyId = companyId)

    suspend fun revokeMemberSessions(companyId: String, memberId: String): SessionRevokeResult =
        api.post("/v1/members/${pathSegment(memberId)}/sessions/revoke", companyId = companyId)

    // -- account (#346) -----------------------------------------------------
    //
    // Company-EXEMPT, both of them: deleting your account is about the person,
    // not one of their workspaces, and somebody who belongs to none must still
    // be able to leave. Passing a company id here would be wrong, not merely
    // unnecessary.

    suspend fun accountDeletionPreview(): AccountDeletionPreview =
        api.get("/v1/account/deletion-preview")

    suspend fun deleteAccount(): AccountDeletionResult = api.deleteReturning("/v1/account")

    suspend fun invites(companyId: String): Page<Invite> =
        api.get("/v1/invites", companyId = companyId)

    /**
     * #521: [note] is why this person is being added, in the inviter's own
     * words, and it is genuinely optional.
     *
     * OMITTED RATHER THAN SENT EMPTY when there is nothing to say. The server
     * normalises blank to null anyway, so both forms store the same row. But
     * `""` on the wire would say an owner typed something, and every future
     * reader of this call would have to know that it does not.
     */
    suspend fun createInvite(
        companyId: String,
        /** Null makes a link to pass on instead of an email. */
        email: String?,
        /** Who the link is for. */
        name: String?,
        role: String,
        note: String? = null,
        numbers: Map<String, String> = emptyMap(),
    ): Invite =
        api.post(
            "/v1/invites",
            buildJsonObject {
                email?.let { put("email", it) }
                name?.let { put("name", it) }
                put("role", role)
                note?.trim()?.takeIf { it.isNotEmpty() }?.let { put("note", it) }
                if (numbers.isNotEmpty()) put("numbers", JsonObject(numbers.mapValues { JsonPrimitive(it.value) }))
            },
            companyId = companyId,
        )

    suspend fun resendInvite(companyId: String, inviteId: String): Invite =
        api.post("/v1/invites/${pathSegment(inviteId)}/resend", companyId = companyId)

    /** The role somebody will join with. */
    suspend fun changeInviteRole(companyId: String, inviteId: String, role: String): Invite =
        api.patch("/v1/invites/${pathSegment(inviteId)}", mapOf("role" to role), companyId = companyId)

    suspend fun changeInviteNumbers(companyId: String, inviteId: String, numbers: Map<String, String>): Invite =
        api.patch("/v1/invites/${pathSegment(inviteId)}", mapOf("numbers" to numbers), companyId = companyId)

    /** The signed-in person's own open invites, from every company. */
    suspend fun myInvites(): Page<Invite> = api.get("/v1/invites/mine", companyId = null)

    suspend fun acceptInvite(inviteId: String): AcceptedInvite =
        api.post("/v1/invites/accept", mapOf("invite_id" to inviteId), companyId = null)

    suspend fun revokeInvite(companyId: String, inviteId: String) {
        api.delete("/v1/invites/${pathSegment(inviteId)}", companyId = companyId)
    }

    // -- numbers ------------------------------------------------------------

    suspend fun numbers(companyId: String): Page<PhoneNumberSummary> =
        api.get("/v1/numbers", companyId = companyId)

    /**
     * Area codes for a city, province, state or digits. With no [search], the one local to
     * this phone, or nothing when the server can't tell.
     */
    suspend fun areaCodes(search: String = "", country: String? = null, locale: String): List<AreaCode> =
        api.get<Page<AreaCode>>(
            "/v1/area-codes",
            query = mapOf("q" to search.ifBlank { null }, "country" to country, "locale" to locale),
        ).data

    suspend fun availableNumbers(
        country: String,
        areaCode: String? = null,
        bestEffort: Boolean = false,
        /**
         * #513: digits the number must contain, honoured by the SEARCH.
         *
         * The picker used to narrow only the batch it already held, so asking
         * for a fresh one silently discarded what had been typed. Telnyx
         * honours `filter[phone_number][contains]` — a comment in the web
         * client claimed otherwise for months and it was wrong.
         */
        contains: String? = null,
        limit: Int = 50,
    ): AvailableNumbersResult = api.get(
        "/v1/available-numbers",
        query = mapOf(
            "country" to country,
            "area_code" to areaCode,
            "best_effort" to if (bestEffort) "true" else null,
            "contains" to contains,
            "limit" to limit.toString(),
        ),
        // Company-exempt route (the onboarding number step runs pre-company).
        companyId = null,
    )

    /** POST /v1/numbers/provision — Idempotency-Key REQUIRED (per intent). */
    suspend fun provisionNumber(
        companyId: String,
        idempotencyKey: String,
        number: NumberPick,
    ): PhoneNumberSummary = api.post(
        "/v1/numbers/provision",
        number.orderBody(),
        companyId = companyId,
        idempotencyKey = idempotencyKey,
    )

    /** POST /v1/numbers/:id/remediate — re-arm a failed row, no new charge. */
    suspend fun remediateNumber(
        companyId: String,
        numberId: String,
        number: NumberPick,
    ): PhoneNumberSummary = api.post(
        "/v1/numbers/${pathSegment(numberId)}/remediate",
        number.orderBody(),
        companyId = companyId,
    )

    private fun NumberPick.orderBody(): JsonObject = buildJsonObject {
        if (e164 != null) put("chosen_number_e164", e164) else put("requested_area_code", areaCode)
    }

    /**
     * DELETE /v1/numbers/:id — owner-only; returns the released row.
     *
     * `code` is the #537 confirmation. Sent only on a retry: the first attempt is
     * what tells us which of the two proofs the server wants.
     */
    suspend fun releaseNumber(
        companyId: String,
        numberId: String,
        code: String? = null,
    ): PhoneNumberSummary =
        api.json.decodeFromString(
            api.raw(
                "DELETE",
                "/v1/numbers/${pathSegment(numberId)}",
                body = code?.let {
                    api.json.encodeToString(
                        buildJsonObject { put("confirmation_code", it) },
                    )
                },
                companyId = companyId,
            ),
        )

    suspend fun numberAccess(companyId: String, numberId: String): NumberAccess =
        api.get("/v1/numbers/${pathSegment(numberId)}/access", companyId = companyId)

    /** #307: this line's identity, resolved with what each field inherits. */
    suspend fun numberIdentity(companyId: String, numberId: String): NumberIdentity =
        api.get("/v1/numbers/${pathSegment(numberId)}/identity", companyId = companyId)

    // -- #309 recorded voicemail greetings ----------------------------------

    /** What this workspace has recorded. */
    suspend fun voicemailGreetings(companyId: String): List<VoicemailGreeting> =
        api.get<Page<VoicemailGreeting>>("/v1/voicemail-greetings", companyId = companyId).data

    /**
     * Record one. Multipart, so it goes through [GreetingUploader] rather than
     * the JSON client — the same door the wrap-up dictation uses.
     */
    suspend fun recordGreeting(
        companyId: String,
        name: String,
        durationMs: Int,
        audio: ByteArray,
        use: GreetingUse,
        locale: String? = null,
    ): VoicemailGreeting =
        GreetingUploader(api, baseUrl).upload(companyId, name, durationMs, audio, use, locale)

    /**
     * #309's record-by-phone path: WE ring the owner, they speak after the beep
     * and hang up.
     *
     * Nothing exists when this returns. The greeting is written only once the
     * recording lands, so the card polls the list rather than trusting a
     * response — a call the owner never answers correctly produces nothing.
     */
    suspend fun greetingCaptureCall(companyId: String, name: String, to: String, use: GreetingUse) {
        api.post<JsonObject, JsonObject>(
            "/v1/voicemail-greetings/capture-call",
            buildJsonObject {
                put("name", name)
                put("to", to)
                put("use_for", use.wire)
            },
            companyId = companyId,
        )
    }

    /** Delete one. Every line using it goes back to the written words. */
    suspend fun deleteGreeting(companyId: String, id: String) {
        api.delete("/v1/voicemail-greetings/${pathSegment(id)}", companyId)
    }

    /**
     * #307: set or CLEAR this line's overrides.
     *
     * A field carrying JsonNull means INHERIT, so the body must send null
     * rather than omit the key — omitting it leaves the override in place,
     * which is the opposite of what "use the workspace's" means.
     */
    suspend fun setNumberIdentity(
        companyId: String,
        numberId: String,
        body: JsonObject,
    ): NumberIdentity = api.patch("/v1/numbers/${pathSegment(numberId)}/identity", body, companyId = companyId)

    suspend fun setNumberAccess(
        companyId: String,
        numberId: String,
        body: JsonObject,
    ): NumberAccess = api.put("/v1/numbers/${pathSegment(numberId)}/access", body, companyId = companyId)

    // -- port-in ------------------------------------------------------------

    suspend fun ports(companyId: String): Page<PortRequest> =
        api.get("/v1/port-requests", companyId = companyId)

    suspend fun checkPortability(companyId: String, phoneE164: String): PortabilityCheck =
        api.post(
            "/v1/port-requests/check",
            buildJsonObject { put("phone_e164", phoneE164) },
            companyId = companyId,
        )

    /** POST /v1/port-requests — Idempotency-Key REQUIRED (per intent). */
    suspend fun createPort(
        companyId: String,
        idempotencyKey: String,
        body: JsonObject,
    ): PortRequest =
        api.post("/v1/port-requests", body, companyId = companyId, idempotencyKey = idempotencyKey)

    /** PUT /v1/port-requests/:id — fix-and-resubmit edits (draft/exception). */
    suspend fun updatePort(companyId: String, portId: String, body: JsonObject): PortRequest =
        api.put("/v1/port-requests/${pathSegment(portId)}", body, companyId = companyId)

    suspend fun uploadPortDocuments(
        companyId: String,
        portId: String,
        parts: List<DocumentUpload>,
        locale: String? = null,
    ): PortRequest = api.json.decodeFromString(
        multipartPut("/v1/port-requests/${pathSegment(portId)}/documents", companyId, parts, locale),
    )

    suspend fun submitPort(companyId: String, portId: String): PortRequest =
        api.post("/v1/port-requests/${pathSegment(portId)}/submit", companyId = companyId)

    suspend fun resubmitPort(companyId: String, portId: String): PortRequest =
        api.post("/v1/port-requests/${pathSegment(portId)}/resubmit", companyId = companyId)

    /** Owner-only. */
    suspend fun cancelPort(companyId: String, portId: String): PortRequest =
        api.post("/v1/port-requests/${pathSegment(portId)}/cancel", companyId = companyId)

    // -- text-enablement ------------------------------------------------------

    suspend fun textEnablements(companyId: String): Page<TextEnablementOrder> =
        api.get("/v1/text-enablements", companyId = companyId)

    /** POST /v1/text-enablements — Idempotency-Key REQUIRED (per intent). */
    suspend fun createTextEnablement(
        companyId: String,
        idempotencyKey: String,
        phoneE164: String,
    ): TextEnablementOrder = api.post(
        "/v1/text-enablements",
        buildJsonObject { put("phone_e164", phoneE164) },
        companyId = companyId,
        idempotencyKey = idempotencyKey,
    )

    suspend fun uploadTextEnablementDocuments(
        companyId: String,
        orderId: String,
        parts: List<DocumentUpload>,
        locale: String? = null,
    ): TextEnablementOrder = api.json.decodeFromString(
        multipartPut("/v1/text-enablements/${pathSegment(orderId)}/documents", companyId, parts, locale),
    )

    suspend fun resubmitTextEnablement(companyId: String, orderId: String): TextEnablementOrder =
        api.post("/v1/text-enablements/${pathSegment(orderId)}/resubmit", companyId = companyId)

    suspend fun requestVerificationCode(
        companyId: String,
        orderId: String,
        method: String,
    ): TextEnablementOrder = api.post(
        "/v1/text-enablements/${pathSegment(orderId)}/verification-codes",
        buildJsonObject { put("verification_method", method) },
        companyId = companyId,
    )

    suspend fun submitVerificationCode(
        companyId: String,
        orderId: String,
        code: String,
    ): TextEnablementOrder = api.post(
        "/v1/text-enablements/${pathSegment(orderId)}/verification-codes/verify",
        buildJsonObject { put("code", code) },
        companyId = companyId,
    )

    /** Owner-only. */
    suspend fun cancelTextEnablement(companyId: String, orderId: String): TextEnablementOrder =
        api.post("/v1/text-enablements/${pathSegment(orderId)}/cancel", companyId = companyId)

    // -- 10DLC registration ---------------------------------------------------

    suspend fun registration(companyId: String): RegistrationDetailPair =
        api.get("/v1/registration", companyId = companyId)

    /** First-submission recovery and rejected-resubmit. */
    suspend fun submitRegistration(companyId: String): RegistrationDetailPair =
        api.post("/v1/registration/submit", companyId = companyId)

    /** Save wizard drafts. Each part must be a COMPLETE draft — the server
     *  validates the whole object, so send every field, not just edits. */
    suspend fun saveRegistrationDraft(
        companyId: String,
        body: JsonObject,
    ): RegistrationDetailPair = api.put("/v1/registration", body, companyId = companyId)

    /** Owner-only: a Canadian company turning US texting on. The one-time fee
     *  the route charges is [US_REGISTRATION_FEE_CENTS] in the company's own
     *  currency, which is what [usRegistrationFee] quotes on the card. */
    suspend fun enableUsTexting(companyId: String): EnableUsResult =
        api.post("/v1/registration/enable-us", companyId = companyId)

    /** Sole-proprietor SMS OTP verification. */
    suspend fun verifyRegistrationOtp(companyId: String, code: String): RegistrationDetailPair =
        api.post(
            "/v1/registration/otp",
            buildJsonObject { put("code", code) },
            companyId = companyId,
        )

    suspend fun resendRegistrationOtp(companyId: String) {
        api.post<JsonObject>("/v1/registration/otp/resend", companyId = companyId)
    }

    // -- billing --------------------------------------------------------------

    suspend fun modules(companyId: String): BillingModules =
        api.get("/v1/billing/modules", companyId = companyId)

    suspend fun setModule(companyId: String, module: String, enabled: Boolean): JsonObject =
        api.post(
            "/v1/billing/modules",
            buildJsonObject {
                put("module", module)
                put("enabled", enabled)
            },
            companyId = companyId,
        )

    /**
     * May this workspace pay for a year, is one already running, and what would ending
     * it pay back? Our server asks Stripe each time, so only the billing screen reads it.
     */
    suspend fun prepayOffer(companyId: String): PrepayOffer =
        api.get("/v1/billing/prepay", companyId = companyId)

    /** Stripe's page for paying a year up front. EXTERNAL browser only. */
    suspend fun buyPrepaidYear(companyId: String): HostedUrl =
        api.post("/v1/billing/prepay", companyId = companyId, query = mapOf("return_to" to "android"))

    /**
     * @param convertPrepaid #583: "yes, end my prepaid year and credit me the rest".
     *
     * Sent only when a year is actually running AND somebody ticked the box. The
     * server refuses the switch without it by design — a prepaid year is only ever
     * ended by a person who read the amount coming back — so a client that set this
     * unconditionally would be asserting consent nobody was asked for.
     */
    suspend fun changePlan(
        companyId: String,
        plan: String,
        convertPrepaid: Boolean = false,
    ): ChangePlanResult =
        api.post(
            "/v1/billing/change-plan",
            buildJsonObject {
                put("plan", plan)
                if (convertPrepaid) put("convert_prepaid", true)
            },
            companyId = companyId,
        )

    suspend fun cancelPlanChange(companyId: String) {
        api.post<JsonObject>("/v1/billing/cancel-plan-change", companyId = companyId)
    }

    /**
     * #277 — why this workspace is leaving, recorded before the handoff.
     *
     * BOTH HALVES ARE OPTIONAL, and a body of `{}` is a real record rather than
     * a malformed one: it says somebody was asked and skipped. So there is
     * nothing to validate here and nothing to refuse to send.
     *
     * Goes through [ApiClient.raw] because the route answers 204 No Content.
     * The typed `post` helpers decode a body, and an empty one is not JSON —
     * they would throw [com.loonext.android.core.net.ApiDecodeException] on a
     * call that had in fact succeeded.
     *
     * Callers MUST NOT await this before handing off to Stripe. It is a
     * statement about a cancellation, not part of one, and a slow or broken
     * analytics write must never be able to stop somebody leaving.
     */
    suspend fun recordCancellationReason(companyId: String, statement: CancellationStatement) {
        api.raw(
            "POST",
            "/v1/billing/cancellation-reason",
            body = api.json.encodeToString(
                JsonObject.serializer(),
                buildJsonObject {
                    // Omitted rather than sent null: an absent key and an
                    // explicit null store the same row, but `"reason": null` on
                    // the wire reads as an answer that was cleared.
                    statement.reason?.let { put("reason", it) }
                    statement.detail?.let { put("detail", it) }
                },
            ),
            companyId = companyId,
        )
    }

    /**
     * #277 follow-up — the reason read BACK, for the canceled-state card.
     *
     * Asked only while the subscription is cancelled: it is a query that can
     * only ever answer non-null for a workspace on its way out, and a paying
     * workspace must never pay for a question it is not asking. Same rule the
     * [missedWhileOff] card beside it follows.
     *
     * The route never serves the free text, so there is nothing here that could
     * quote somebody's parting words back at them.
     */
    suspend fun statedCancellationReason(companyId: String): StatedCancellationReason =
        api.get("/v1/billing/cancellation-reason", companyId = companyId)

    /**
     * #277 follow-up — "stop showing me this", stamped for THIS cancellation.
     *
     * Through [ApiClient.raw] because the route answers 204 No Content: the
     * typed helpers decode a body, and an empty one is not JSON, so they would
     * throw on a call that had in fact succeeded.
     *
     * There is nothing to read back. The stamp is compared against
     * `canceled_at` by the client that drew the card, and the caller already
     * knows it pressed the button — so this returns Unit and the card hides
     * itself optimistically rather than waiting on a round trip to stop
     * showing something somebody just declined.
     */
    suspend fun dismissWinback(companyId: String) {
        api.raw("POST", "/v1/billing/dismiss-winback", body = "{}", companyId = companyId)
    }

    /** Hosted Stripe Billing Portal URL — open in an EXTERNAL browser. */
    suspend fun billingPortal(companyId: String): HostedUrl =
        api.post("/v1/billing/portal", companyId = companyId, query = mapOf("return_to" to "android"))

    /** Stripe's payment page. It leads back to this app. EXTERNAL browser only. */
    suspend fun checkout(companyId: String, plan: String, expectedCurrency: String? = null): CheckoutPage =
        api.post(
            "/v1/billing/checkout",
            buildJsonObject {
                put("plan", plan)
                if (expectedCurrency != null) put("expected_currency", expectedCurrency)
            },
            companyId = companyId,
            query = mapOf("return_to" to "android"),
        )

    // -- setting up a business --------------------------------------------------

    /** Makes the workspace, unpaid, and answers with its id. */
    suspend fun createCompany(name: String, number: NumberPick, locale: String): String =
        api.post<CreatedCompany, JsonObject>(
            "/v1/companies",
            buildJsonObject {
                put("name", name)
                put("country", number.country)
                put("requested_area_code", number.areaCode)
                number.e164?.let { put("chosen_number_e164", it) }
                put("us_texting_enabled", number.country == "US")
                put("locale", locale)
            },
        ).id

    /** Changes a workspace that hasn't paid yet. */
    suspend fun updateUnpaidCompany(company: CompanyView, name: String, number: NumberPick): CompanyView =
        updateCompany(
            company.id,
            buildJsonObject {
                put("name", name)
                put("country", number.country)
                put("requested_area_code", number.areaCode)
                put("chosen_number_e164", number.e164)
                put("us_texting_enabled", number.country == "US" || (company.country == "CA" && company.us_texting_enabled))
            },
        )

    /** The currency each plan would be charged in. */
    suspend fun checkoutCurrencies(companyId: String): Map<String, String> =
        api.get("/v1/billing/checkout-currencies", companyId = companyId)

    /** Whether the payment went through. Safe to ask again. */
    suspend fun confirmCheckout(companyId: String, sessionId: String): Boolean =
        api.post<CheckoutConfirmation, JsonObject>(
            "/v1/billing/confirm-checkout",
            buildJsonObject { put("sessionId", sessionId) },
            companyId = companyId,
        ).confirmed

    // -- #523 numbers the plan does not cover ---------------------------------

    /**
     * What this workspace holds that its plan does not cover, and both ways back.
     *
     * ASKED ONLY WHEN A SUSPENDED ROW EXISTS. The company view already carries
     * every number's status, so the caller can tell for free whether the answer
     * could be anything but empty — and a workspace with nothing on hold must
     * never pay for the query. Same rule [missedWhileOff] and
     * [statedCancellationReason] beside it follow, and the route's own docblock
     * gives the same reason for not folding this into `company_view`.
     *
     * Behind `billing.manage` like every /v1/billing route, so a member cannot
     * call it at all — which is why the numbers screen explains a hold from
     * [CompanyView.subscription_status] instead of from this.
     */
    suspend fun heldNumbers(companyId: String): HeldNumbers =
        api.get("/v1/billing/held-numbers", companyId = companyId)

    /**
     * Buy the capacity for ONE held number and bring it back.
     *
     * The Idempotency-Key is REQUIRED — the route 422s without it — and it must
     * be one key per intent, reused across retries of the same press. The route
     * raises the extra-number quantity with `always_invoice`, so a second key
     * for the same decision is a second charge.
     *
     * A [ReinstateResult] with `already_active` is a SUCCESS: the number was
     * back before the press landed, and nothing was billed.
     */
    suspend fun reinstateHeldNumber(
        companyId: String,
        numberId: String,
        idempotencyKey: String,
    ): ReinstateResult = api.post(
        "/v1/billing/held-numbers/${pathSegment(numberId)}/reinstate",
        buildJsonObject { },
        companyId = companyId,
        idempotencyKey = idempotencyKey,
    )

    // -- #277 the paid pause --------------------------------------------------

    /**
     * May this workspace pause, what would it cost, and is it paused already?
     *
     * ASKED BEFORE ANYTHING IS OFFERED, because the price comes from Stripe and
     * a pause control with no figure beside it would ask somebody to agree to a
     * recurring charge we declined to name. [PauseState.eligible] already has
     * that folded in server-side, so the caller's whole job is to render nothing
     * when it is false.
     *
     * Costs a Stripe round trip, so callers ask only where an answer could
     * matter: a workspace with no plan, or one already cancelled, can neither
     * pause nor be paused.
     */
    suspend fun pauseState(companyId: String): PauseState =
        api.get("/v1/billing/pause", companyId = companyId)

    /**
     * Hold the number, stop the texting.
     *
     * The route re-reads the database mirror after the Stripe swap and answers
     * 409 — with a sentence written for the customer — rather than reporting a
     * success it cannot see. So a returned [PauseResult] is the pause that
     * exists, and the caller must render THAT rather than assuming the request
     * did what it asked. On failure show [ApiException.message] as it arrives.
     */
    suspend fun pausePlan(companyId: String): PauseResult =
        api.post("/v1/billing/pause", companyId = companyId)

    /** Come back in the spring. Re-read and 409'd the same way as [pausePlan]. */
    suspend fun resumePlan(companyId: String): ResumeResult =
        api.post("/v1/billing/resume", companyId = companyId)

    // -- multipart ------------------------------------------------------------

    /**
     * Multipart PUT for the document-upload routes. [ApiClient.raw] only
     * carries JSON string bodies, so this builds its own OkHttp call with the
     * same bearer ([ApiClient.freshSession] refreshes proactively) and decodes
     * failures through the same SPEC §7 envelope.
     */
    private suspend fun multipartPut(
        path: String,
        companyId: String,
        parts: List<DocumentUpload>,
        /**
         * The READER's language, carried in from the composable that started
         * the upload. This class is not a composable, and the two sentences
         * below are ours rather than the server's — everything the API refuses
         * with arrives already phrased for a person and is shown as written.
         */
        locale: String? = null,
    ): String {
        val session = api.freshSession() ?: throw ApiException(
            ApiErrorCode.UNAUTHORIZED,
            AppStrings.translate(locale, "settingsMore.signedOut"),
            401,
        )
        val body = MultipartBody.Builder().setType(MultipartBody.FORM).apply {
            parts.forEach { part ->
                addFormDataPart(
                    part.fieldName,
                    part.fileName,
                    part.bytes.toRequestBody(part.mimeType.toMediaType()),
                )
            }
        }.build()
        val request = Request.Builder()
            .url(apiUrl(baseUrl, path))
            .header("Authorization", "Bearer ${session.accessToken}")
            .header("X-Company-Id", companyId)
            .put(body)
            .build()
        val answer = try {
            api.http.newCall(request).awaitText()
        } catch (_: IOException) {
            throw ApiException(
                ApiErrorCode.NETWORK,
                AppStrings.translate(locale, "settingsMore.cantReachLoonext"),
                0,
            )
        }
        return ApiClient.RawResponse(answer.status, answer.text).expectSuccess(api.json)
    }
}
