import Foundation

/// The one HTTP round-trip `ApiClient` performs. Production is a thin wrapper
/// over `URLSession.shared`; tests inject a canned-response stub so controller
/// behavior is verifiable without a live backend (the conformance lives on our
/// own `Sendable` type, never retroactively on Foundation's `URLSession`).
protocol HTTPClient: Sendable {
    func data(for request: URLRequest) async throws -> (Data, URLResponse)
}

struct URLSessionHTTPClient: HTTPClient {
    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        try await URLSession.shared.data(for: request)
    }
}

/// The /v1 API client: bearer injection from `SessionStore`, X-Company-Id
/// tenancy header, proactive token refresh, single-flight refresh on 401
/// (with stale-token force-refresh), SPEC §7 envelope decoding, and
/// Idempotency-Key passthrough for the send paths that require it.
actor ApiClient {
    private let sessionStore: SessionStore
    private let auth: SupabaseAuth
    private let baseURL: URL
    private let transport: HTTPClient
    private let offlineReads: StoreCache?
    /// D224: ticks still waiting for a signal, shown in everything that is read.
    private let savedTicks: @Sendable () async -> [SavedTick]
    private var refreshTask: Task<Session?, Error>?

    /// Set by the app shell; called when the refresh token itself is rejected.
    private var onSignedOut: (@Sendable () -> Void)?

    /// Fires with every fresh access token — realtime re-auths from this.
    private var onTokenRefreshed: (@Sendable (String) -> Void)?

    init(
        sessionStore: SessionStore,
        auth: SupabaseAuth,
        baseURL: URL = AppConfig.apiURL,
        transport: HTTPClient = URLSessionHTTPClient(),
        offlineReads: StoreCache? = nil,
        savedTicks: @escaping @Sendable () async -> [SavedTick] = { [] }
    ) {
        self.sessionStore = sessionStore
        self.auth = auth
        self.baseURL = baseURL
        self.transport = transport
        self.offlineReads = offlineReads
        self.savedTicks = savedTicks
    }

    func setSignedOutHandler(_ handler: @escaping @Sendable () -> Void) {
        onSignedOut = handler
    }

    func setTokenRefreshedHandler(_ handler: @escaping @Sendable (String) -> Void) {
        onTokenRefreshed = handler
    }

    // MARK: - Typed verbs

    func get<T: Decodable & Sendable>(
        _ path: String,
        query: [String: String?] = [:],
        companyId: String? = nil,
        useOfflineFallback: Bool = true,
        cacheInMemory: Bool = false
    ) async throws -> T {
        guard let offlineReads,
              let scope = cacheScope(path, query, companyId, allowMemory: cacheInMemory) else {
            let data = try await raw("GET", path, query: query, companyId: companyId)
            return try Self.decode(path, await withSavedTicks(data, query))
        }
        do {
            let data = try await raw("GET", path, query: query, companyId: companyId, expectedUserId: scope.userId)
            let response: T = try Self.decode(path, await withSavedTicks(data, query))
            await offlineReads.write(data, for: scope.key, onDisk: scope.onDisk) { [sessionStore, userId = scope.userId] in
                sessionStore.current()?.userId == userId
            }
            guard sessionStore.current()?.userId == scope.userId else { throw CancellationError() }
            return response
        } catch let failure as ApiError {
            if failure.invalidatesOfflineReads {
                await offlineReads.remove(scope.key)
            }
            if scope.onDisk, useOfflineFallback, failure.code == ApiErrorCode.network,
               let data = await offlineReads.read(scope.key),
               sessionStore.current()?.userId == scope.userId,
               let cached: T = try? Self.decode(path, await withSavedTicks(data, query)) {
                return cached
            }
            throw failure
        }
    }

    func cachedGet<T: Decodable & Sendable>(
        _ path: String,
        query: [String: String?] = [:],
        companyId: String
    ) async -> T? {
        guard let offlineReads, let scope = cacheScope(path, query, companyId, allowMemory: true),
              let data = await offlineReads.read(scope.key, onDisk: scope.onDisk),
              sessionStore.current()?.userId == scope.userId else { return nil }
        return try? Self.decode(path, await withSavedTicks(data, query))
    }

    private func withSavedTicks(_ data: Data, _ query: [String: String?]) async -> Data {
        showingSavedTicks(data, query: query, ticks: await savedTicks())
    }

    private func cacheScope(
        _ path: String, _ query: [String: String?], _ companyId: String?, allowMemory: Bool
    ) -> (key: String, userId: String, onDisk: Bool)? {
        guard let companyId, let userId = sessionStore.current()?.userId else { return nil }
        let onDisk = isOfflineRead(path: path, query: query, userId: userId)
        guard onDisk || allowMemory else { return nil }
        let parts = [userId, companyId, path] + query.compactMapValues { $0 }
            .sorted { $0.key < $1.key }
            .flatMap { [$0.key, $0.value] }
        guard let encoded = try? JSONEncoder().encode(parts) else { return nil }
        return (String(decoding: encoded, as: UTF8.self), userId, onDisk)
    }

    func post<T: Decodable & Sendable>(
        _ path: String,
        body: (some Encodable & Sendable)? = nil as JSONValue?,
        companyId: String? = nil,
        idempotencyKey: String? = nil,
        expectedUserId: String? = nil
    ) async throws -> T {
        try Self.decode(
            path,
            await raw(
                "POST",
                path,
                body: Self.encode(body),
                companyId: companyId,
                idempotencyKey: idempotencyKey,
                expectedUserId: expectedUserId
            )
        )
    }

    func patch<T: Decodable & Sendable>(
        _ path: String,
        body: some Encodable & Sendable,
        companyId: String? = nil,
        expectedUserId: String? = nil
    ) async throws -> T {
        try Self.decode(
            path,
            await raw(
                "PATCH", path, body: Self.encode(body), companyId: companyId, expectedUserId: expectedUserId
            )
        )
    }

    func put<T: Decodable & Sendable>(
        _ path: String,
        body: some Encodable & Sendable,
        companyId: String? = nil
    ) async throws -> T {
        try Self.decode(path, await raw("PUT", path, body: Self.encode(body), companyId: companyId))
    }

    func delete(_ path: String, query: [String: String?] = [:], companyId: String? = nil) async throws {
        _ = try await raw("DELETE", path, query: query, companyId: companyId)
    }

    /// DELETE whose response body matters. Most of ours return 204 and the
    /// plain `delete` is right; account deletion (#346) reports what it
    /// actually did, and a screen that says "deleted" without reading that is
    /// guessing.
    func deleteReturning<T: Decodable & Sendable>(
        _ path: String,
        query: [String: String?] = [:],
        companyId: String? = nil
    ) async throws -> T {
        try Self.decode(path, await raw("DELETE", path, query: query, companyId: companyId))
    }

    // MARK: - Core

    /// Execute a request and return the response body. 401 triggers ONE
    /// single-flight refresh + retry; a second 401 (or a failed refresh) signs
    /// the user out.
    func raw(
        _ method: String,
        _ path: String,
        query: [String: String?] = [:],
        body: Data? = nil,
        companyId: String? = nil,
        idempotencyKey: String? = nil,
        expectedUserId: String? = nil
    ) async throws -> Data {
        guard let session = try await freshSession() else {
            throw ApiError(
                code: ApiErrorCode.unauthorized,
                message: "You're signed out.",
                httpStatus: 401,
                messageKey: "common.errSignedOut"
            )
        }
        let first = try await execute(
            method, path,
            query: query, body: body, token: scopedToken(session, expectedUserId),
            companyId: companyId, idempotencyKey: idempotencyKey
        )
        if first.status != 401 {
            return try first.expectSuccess()
        }
        // Access token rejected — refresh once (single-flight) and retry.
        // Force past the expiry check: the server just told us it's dead.
        guard let refreshed = try await refreshNow(staleToken: session.accessToken) else {
            onSignedOut?()
            throw ApiError(
                code: ApiErrorCode.unauthorized,
                message: "Session expired.",
                httpStatus: 401,
                messageKey: "common.errSessionExpired"
            )
        }
        let second = try await execute(
            method, path,
            query: query, body: body, token: scopedToken(refreshed, expectedUserId),
            companyId: companyId, idempotencyKey: idempotencyKey
        )
        if second.status == 401 {
            onSignedOut?()
        }
        return try second.expectSuccess()
    }

    private func scopedToken(_ session: Session, _ expectedUserId: String?) throws -> String {
        if let expectedUserId, session.userId != expectedUserId {
            throw CancellationError()
        }
        return session.accessToken
    }

    /// A request whose outcome nobody reads (ring beacons): one attempt, no
    /// refresh-and-retry, no sign-out, and nothing in DiagnosticsLog. A
    /// refusal of evidence is not a failure a support report should show,
    /// and an older server without the route would otherwise add a line per
    /// ring.
    func sendQuietly(
        _ method: String,
        _ path: String,
        body: Data?,
        companyId: String?
    ) async {
        guard let session = try? await freshSession() else { return }
        _ = try? await execute(
            method, path,
            query: [:], body: body, token: session.accessToken,
            companyId: companyId, idempotencyKey: nil, quiet: true
        )
    }

    /// Returns a session whose access token is not (about to be) expired.
    private func freshSession() async throws -> Session? {
        guard let session = sessionStore.current() else { return nil }
        if !session.isExpired { return session }
        return try await refreshNow()
    }

    /// Single-flight refresh. `staleToken` is the access token the server just
    /// rejected — when the stored token still equals it, refresh even if the
    /// clock says it's fine; when it differs, someone already refreshed.
    ///
    /// A network failure THROWS (the session is kept — the request fails as
    /// network); a rejected refresh token clears the store and returns nil.
    private func refreshNow(staleToken: String? = nil) async throws -> Session? {
        if let inFlight = refreshTask {
            // Single-flight: wait out the in-flight refresh, then re-evaluate
            // against the (possibly replaced) stored session.
            _ = try? await inFlight.value
            return try await refreshNow(staleToken: staleToken)
        }
        guard let current = sessionStore.current() else { return nil }
        let alreadyReplaced = staleToken != nil && current.accessToken != staleToken
        if (staleToken == nil || alreadyReplaced) && !current.isExpired {
            return current
        }
        let task = Task<Session?, Error> { [sessionStore, auth] in
            do {
                let next = try await auth.refresh(refreshToken: current.refreshToken).session
                sessionStore.save(next)
                return next
            } catch let error as ApiError where error.isTransient {
                // Transient — keep the session. Only a network error was treated
                // as transient before, so a Supabase 5xx or a 429 during a token
                // refresh fell through to the clear() below and signed the user
                // out of a session that was still perfectly valid. A refresh
                // token is only actually dead when the server SAYS so (a 4xx),
                // and losing it costs the user a full re-login.
                throw error
            } catch is CancellationError {
                // A cancelled refresh says nothing about the token's validity.
                throw CancellationError()
            } catch {
                sessionStore.clear() // Refresh token rejected — the session is dead.
                return nil
            }
        }
        refreshTask = task
        defer { refreshTask = nil }
        let next = try await task.value
        if let next {
            onTokenRefreshed?(next.accessToken)
        }
        return next
    }

    private struct RawResponse {
        let status: Int
        let data: Data

        func expectSuccess() throws -> Data {
            if (200 ..< 300).contains(status) { return data }
            let parsed = try? JSONDecoder().decode(ErrorEnvelope.self, from: data)
            let code = parsed?.error.code ?? ApiErrorCode.internalError
            // #337: the CODE and the status, never the message. Our own copy
            // can quote a customer's number back at them ("+1... has opted
            // out"), so a message on a screen somebody screenshots and sends us
            // is a leak waiting for the right error.
            // #555: and the server's own reference, which is not customer content
            // and is the only thing that finds this failure in the logs.
            let requestId = parsed?.error.request_id
            DiagnosticsLog.record(
                .api,
                "request_failed",
                detail: [code, "\(status)", requestId]
                    .compactMap { $0 }
                    .joined(separator: " ")
            )
            // #228: the server's English sentence remains useful to old builds
            // and diagnostics. New endpoints may pair it with a catalogue key,
            // which keeps the same specific instruction in the reader's locale.
            // Only a locally composed fallback invents its key here.
            let serverMessage = parsed?.error.message
            throw ApiError(
                code: code,
                message: serverMessage ?? "Something went wrong (\(status)).",
                httpStatus: status,
                requestId: requestId,
                messageKey: parsed?.error.message_key
                    ?? (serverMessage == nil ? "common.errServer" : nil),
                messageVars: parsed?.error.message_vars
                    ?? ["status": String(status)]
            )
        }
    }

    private func execute(
        _ method: String,
        _ path: String,
        query: [String: String?],
        body: Data?,
        token: String,
        companyId: String?,
        idempotencyKey: String?,
        quiet: Bool = false
    ) async throws -> RawResponse {
        // `appending(path:)` escapes a "?", which makes an address the server doesn't have.
        let parts = path.split(separator: "?", maxSplits: 1).map(String.init)
        guard var components = URLComponents(
            url: baseURL.appending(path: parts[0]),
            resolvingAgainstBaseURL: false
        ) else {
            throw ApiError(
                code: ApiErrorCode.network,
                message: "Bad request URL.",
                httpStatus: 0,
                messageKey: "common.errNetwork"
            )
        }
        if parts.count > 1 { components.percentEncodedQuery = parts[1] }
        let items = query.compactMap { key, value in value.map { URLQueryItem(name: key, value: $0) } }
        if !items.isEmpty {
            components.queryItems = (components.queryItems ?? []) + items
        }
        guard let url = components.url else {
            throw ApiError(
                code: ApiErrorCode.network,
                message: "Bad request URL.",
                httpStatus: 0,
                messageKey: "common.errNetwork"
            )
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        // #236: which app is calling, so the signed-in-devices list can say
        // "iPhone or iPad" instead of guessing from a user agent. Set here, on
        // every request — one that skipped it would show up in somebody's own
        // security screen as an unrecognised device.
        request.setValue("ios", forHTTPHeaderField: "X-Client")
        // #339: which build. Same reasoning as X-Client — a request that
        // omitted it reports as "no version", which is the bucket a
        // server-set floor blocks.
        if let appVersion = AppVersion.current {
            request.setValue(appVersion, forHTTPHeaderField: "X-App-Version")
        }
        if let companyId {
            request.setValue(companyId, forHTTPHeaderField: "X-Company-Id")
        }
        if let idempotencyKey {
            request.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key")
        }
        if body != nil {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        request.httpBody = body

        do {
            let (data, response) = try await transport.data(for: request)
            return RawResponse(status: (response as? HTTPURLResponse)?.statusCode ?? 0, data: data)
        } catch is CancellationError {
            // Cancellation is not a network failure. Folding it into the
            // catch-all below turned every routine cancellation — a screen
            // dismissed, a task re-keyed by a realtime tick — into a false
            // "Can't reach Loonext. Check your connection.", which callers then
            // rendered as a real error over perfectly healthy connectivity.
            throw CancellationError()
        } catch let urlError as URLError where urlError.code == .cancelled {
            // URLSession reports the same thing its own way.
            throw CancellationError()
        } catch {
            // Transport failure: no HTTP response at all. Recorded separately
            // from an error envelope because "the server said no" and "the
            // server was never reached" are the two answers a support
            // conversation is actually trying to tell apart.
            if !quiet {
                DiagnosticsLog.record(.api, "unreachable")
            }
            throw ApiError(
                code: ApiErrorCode.network,
                message: "Can't reach Loonext. Check your connection.",
                httpStatus: 0,
                messageKey: "common.errNetwork"
            )
        }
    }

    /// #555: the path travels with the data, so a failure can name the route.
    ///
    /// A decode failure used to throw a bare `DecodingError`, which is not an
    /// `ApiError`, so `userMessage` gave the generic line and nothing was recorded
    /// anywhere. The screen was blank and the reason was gone.
    ///
    /// Only `decodeSummary` reaches the log — the case and the coding path, never
    /// a value. `DiagnosticsLog` does not scrub, and what it holds rides into the
    /// support email from Settings > Help.
    private static func decode<T: Decodable>(_ path: String, _ data: Data) throws -> T {
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            let summary = decodeSummary(error)
            DiagnosticsLog.record(.api, "decode \(path)", detail: summary)
            throw ApiDecodeError(path: path, summary: summary)
        }
    }

    private static func encode(_ body: (some Encodable)?) -> Data? {
        guard let body else { return Data("{}".utf8) }
        return try? JSONEncoder().encode(body)
    }
}
