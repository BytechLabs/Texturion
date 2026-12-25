package com.loonext.android.features.calls

import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallEffects
import com.loonext.android.core.model.Member
import com.loonext.android.core.model.Page
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.pathSegment
import kotlinx.serialization.Serializable

/**
 * GET /v1/calls/:sessionId/voicemail — a short-lived (1h) signed URL. Minted
 * per playback and NEVER cached/persisted (SPEC: signed attachment URLs are
 * always fetched on view). Extension model (core/model doesn't carry it yet —
 * flagged for the integrator).
 */
@Serializable
data class VoicemailPlayback(
    val url: String,
    val seconds: Int = 0,
    /**
     * The words, written down. Carried on the playback response as well as the
     * call row, because the server transcribes a recording that has no
     * transcript yet on this very request: recordings from before
     * transcription existed, and any whose transcription failed at the time,
     * get their words on first play.
     */
    val transcript: String? = null,
)

/** The calls tab's typed /v1 reads (log, voicemail, teammate names). */
class CallsRepository(private val api: ApiClient) {
    /** #691: delete a call or its voicemail to the Trash, and restore (Undo). */
    val deletion = com.loonext.android.core.data.RecordDeletionRepository(api)

    /** Company call log, newest first, cursor-paged, #106-filtered in SQL. */
    suspend fun calls(
        companyId: String,
        outcome: String? = null,
        cursor: String? = null,
        limit: Int = 25,
        /** #725: only the calls a routing or an end reason touched. */
        reason: String? = null,
        phoneLineId: String? = null,
        louActivity: Boolean = false,
    ): Page<Call> = api.get(
        "/v1/calls",
        query = mapOf(
            "outcome" to outcome,
            "reason" to reason,
            "phone_number_id" to phoneLineId,
            "lou_activity" to "1".takeIf { louActivity },
            "cursor" to cursor,
            "limit" to limit.toString(),
        ),
        companyId = companyId,
    )

    /** One call, by its carrier session id: the call's own page. */
    suspend fun call(companyId: String, sessionId: String): Call =
        api.get("/v1/calls/${pathSegment(sessionId)}", companyId = companyId)

    /** #725: 30-day counts per reason, for the settings that cause them (settings.manage). */
    suspend fun effects(companyId: String): CallEffects =
        api.get("/v1/calls/effects", companyId = companyId)

    /** Mint a fresh signed playback URL — on demand, per view. */
    suspend fun voicemail(companyId: String, sessionId: String): VoicemailPlayback =
        api.get("/v1/calls/${pathSegment(sessionId)}/voicemail", companyId = companyId)

    /** Member display names for the transfer picker (targets are id-only). */
    suspend fun members(companyId: String): Page<Member> = api.get(
        "/v1/members",
        query = mapOf("limit" to "100"),
        companyId = companyId,
    )
}
