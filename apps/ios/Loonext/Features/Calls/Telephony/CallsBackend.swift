import Foundation

/// Typed /v1 calls for the softphone's server side: token mint, outbound
/// authorization, live-call ops, log/voicemail reads. Mirrors the Android
/// `telephony/CallsApi.kt` + `features/calls/CallsData.kt` twins.
///
/// Wire models that Core/Model doesn't carry yet live here (extension models
/// per the mobile build rules — flagged for the integrator to hoist into
/// Core/Model when convenient). Property names ARE the wire names
/// (CodableDefaults.swift rule).

/// POST /v1/calls/browser response.
///
/// #213: the SERVER dials the customer now, so the client no longer dials with
/// `client_state` — `call_session_id` (S) is the key field: the client keys its
/// pending placement on it and correlates the server-dialed placer (op) INVITE
/// (`X-Loonext-Session=S`) to it. `from`/`to` are the business + customer
/// numbers for the "Calling…" display. `client_state` is kept for wire-shape
/// stability (still returned) but is decode-safe/optional — the client never
/// uses it. `call_session_id` is optional so a pre-#211/kill-switch server that
/// returns none still decodes (placeCall then fails honestly).
struct BrowserCallAuth: Codable, Sendable {
    let from: String
    let to: String
    let client_state: String?
    let call_session_id: String?
}

struct OutboundCallBody: Codable, Sendable {
    let conversation_id: String?
    let contact_id: String?
    let to: String?
    let phone_number_id: String?
    var contact_phone_e164: String? = nil
}

/// GET /v1/calls/live/by-leg/:ccid — ring leg -> customer session.
struct LegResolution: Codable, Sendable {
    let call_session_id: String
}

/// GET /v1/calls/live/:sessionId — the call bar facts (notes deep-link).
struct LiveCallFacts: Codable, Sendable {
    let conversation_id: String?
    let caller_e164: String?
}

struct TransferTarget: Codable, Sendable {
    let user_id: String
    @Default<DefaultFalse> var busy: Bool
    var has_push_channel: Bool? = nil
}

struct TransferTargets: Codable, Sendable {
    @Default<DefaultEmptyList<TransferTarget>> var targets: [TransferTarget]
}

struct TransferAck: Codable, Sendable {
    let status: String
}

struct RingAck: Codable, Sendable {
    let ok: Bool
    let rang: Bool?
    let state: String?
    let reason: String?
}

struct RingSessionState: Decodable, Sendable {
    let state: String?
}

/// GET /v1/calls/:sessionId/voicemail — a short-lived (1h) signed URL. Minted
/// per playback and NEVER cached/persisted (SPEC: signed attachment URLs are
/// always fetched on view).
struct VoicemailPlayback: Codable, Sendable {
    let url: String
    @Default<DefaultZero> var seconds: Int
    /// The words, written down. Carried on the playback response as well as
    /// the call row, because the server transcribes a recording that has no
    /// transcript yet on this very request: recordings from before
    /// transcription existed, and any whose transcription failed at the time,
    /// get their words on first play.
    var transcript: String?
}

private struct TransferBody: Codable, Sendable {
    let target_user_id: String
}

private struct RingMeBody: Encodable, Sendable {
    let no_local_leg: Bool
    let transfer_id: String?
}

/// The endpoints `SoftphoneCore` drives — a protocol seam so the core's
/// orchestration unit-tests against a fake without URL stubbing.
protocol CallsBackend: Sendable {
    /// Mint the Telnyx login token — on start/recovery ONLY (rate-limited).
    func mintToken(companyId: String) async throws -> WebRtcToken

    /// Authorize an outbound call (all gates run server-side; no dial yet).
    func authorizeBrowserCall(
        companyId: String,
        conversationId: String?,
        contactId: String?,
        to: String?,
        phoneNumberId: String?,
        contactPhoneE164: String?
    ) async throws -> BrowserCallAuth

    /// Resolve an answered inbound RING leg to the customer call_session_id —
    /// REQUIRED before any live-call op on an inbound answer (the ring leg has
    /// its own session; acting on it addresses the wrong call).
    func resolveByLeg(companyId: String, legCcid: String) async throws -> LegResolution

    func liveFacts(companyId: String, sessionId: String) async throws -> LiveCallFacts

    func transferTargets(companyId: String, sessionId: String) async throws -> TransferTargets
    func startConsult(companyId: String, sessionId: String, targetUserId: String) async throws -> TransferAck
    func completeConsult(companyId: String, sessionId: String) async throws -> TransferAck
    func cancelConsult(companyId: String, sessionId: String) async throws -> TransferAck

    func blindTransfer(
        companyId: String,
        sessionId: String,
        targetUserId: String
    ) async throws -> TransferAck

    /// Push-to-wake part 2: re-ring THIS member for a still-ringing call.
    func sessionState(companyId: String, sessionId: String) async throws -> RingSessionState
    func ringMe(companyId: String, sessionId: String, noLocalLeg: Bool, transferId: String?) async throws -> RingAck
}

/// The real backend over `ApiClient`, plus the calls tab's typed reads.
struct CallsService: CallsBackend {
    let api: ApiClient

    func mintToken(companyId: String) async throws -> WebRtcToken {
        try await api.post("/v1/webrtc/token", companyId: companyId)
    }

    func authorizeBrowserCall(
        companyId: String,
        conversationId: String? = nil,
        contactId: String? = nil,
        to: String? = nil,
        phoneNumberId: String? = nil,
        contactPhoneE164: String? = nil
    ) async throws -> BrowserCallAuth {
        try await api.post(
            "/v1/calls/browser",
            body: OutboundCallBody(
                conversation_id: conversationId,
                contact_id: contactId,
                to: to,
                phone_number_id: phoneNumberId,
                contact_phone_e164: contactPhoneE164
            ),
            companyId: companyId
        )
    }

    func resolveByLeg(companyId: String, legCcid: String) async throws -> LegResolution {
        try await api.get("/v1/calls/live/by-leg/\(legCcid)", companyId: companyId)
    }

    func liveFacts(companyId: String, sessionId: String) async throws -> LiveCallFacts {
        try await api.get("/v1/calls/live/\(sessionId)", companyId: companyId)
    }

    func transferTargets(companyId: String, sessionId: String) async throws -> TransferTargets {
        try await api.get("/v1/calls/live/\(sessionId)/targets", companyId: companyId)
    }

    func startConsult(companyId: String, sessionId: String, targetUserId: String) async throws -> TransferAck {
        try await api.post(
            "/v1/calls/live/\(sessionId)/consult",
            body: TransferBody(target_user_id: targetUserId),
            companyId: companyId
        )
    }

    func completeConsult(companyId: String, sessionId: String) async throws -> TransferAck {
        try await api.post("/v1/calls/live/\(sessionId)/consult/complete", companyId: companyId)
    }

    func cancelConsult(companyId: String, sessionId: String) async throws -> TransferAck {
        try await api.post("/v1/calls/live/\(sessionId)/consult/cancel", companyId: companyId)
    }

    func blindTransfer(
        companyId: String,
        sessionId: String,
        targetUserId: String
    ) async throws -> TransferAck {
        try await api.post(
            "/v1/calls/live/\(sessionId)/transfer",
            body: TransferBody(target_user_id: targetUserId),
            companyId: companyId
        )
    }

    func sessionState(companyId: String, sessionId: String) async throws -> RingSessionState {
        try await api.get("/v1/calls/live/\(sessionId)/state", companyId: companyId)
    }

    func ringMe(companyId: String, sessionId: String, noLocalLeg: Bool, transferId: String?) async throws -> RingAck {
        let path: ApiPath = transferId == nil
            ? "/v1/calls/live/\(sessionId)/ring-me"
            : "/v1/calls/live/\(sessionId)/transfer/ring-me"
        return try await api.post(
            path,
            body: RingMeBody(no_local_leg: noLocalLeg, transfer_id: transferId),
            companyId: companyId
        )
    }

    func decline(companyId: String, sessionId: String?) async throws {
        let path: ApiPath = sessionId.map { "/v1/calls/live/\($0)/decline" }
            ?? "/v1/calls/live/decline-mine"
        let _: RingAck = try await api.post(path, companyId: companyId)
    }

    // MARK: - Calls tab reads (not part of the core seam)

    /// Company call log, newest first, cursor-paged, #106-filtered in SQL.
    func calls(
        companyId: String,
        outcome: String? = nil,
        cursor: String? = nil,
        limit: Int = 25,
        reason: String? = nil,
        phoneLineId: String? = nil,
        louActivity: Bool = false
    ) async throws -> Page<Call> {
        try await api.get(
            "/v1/calls",
            query: [
                "outcome": outcome,
                "cursor": cursor,
                "limit": String(limit),
                "reason": reason,
                "phone_number_id": phoneLineId,
                "lou_activity": louActivity ? "1" : nil,
            ],
            companyId: companyId,
            cacheInMemory: cursor == nil
        )
    }

    /// One call, by its carrier session id: the call's own page.
    func call(companyId: String, sessionId: String) async throws -> Call {
        try await api.get("/v1/calls/\(sessionId)", companyId: companyId, cacheInMemory: true)
    }

    /// #725: 30-day counts per reason, for the settings that cause them (settings.manage).
    func effects(companyId: String) async throws -> CallEffects {
        try await api.get("/v1/calls/effects", companyId: companyId)
    }

    /// Mint a fresh signed playback URL — on demand, per view.
    func voicemail(companyId: String, sessionId: String) async throws -> VoicemailPlayback {
        try await api.get("/v1/calls/\(sessionId)/voicemail", companyId: companyId)
    }

    /// Member display names for the transfer picker (targets are id-only).
    func members(companyId: String) async throws -> Page<Member> {
        try await api.get(
            "/v1/members",
            query: ["limit": "100"],
            companyId: companyId
        )
    }
}
