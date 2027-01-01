import Foundation

/// What this person can prove it's them with: the factor to ask for each way.
struct SecondFactors: Equatable, Sendable {
    var passkey: String?
    var code: String?
}

/// Shows the phone's own passkey sheet for the server's options, and answers with the
/// response. Nil when the person closed it.
typealias AskForPasskey = @MainActor (_ optionsJson: String) async throws -> String?

extension SettingsRepository {
    func secondFactors() async throws -> SecondFactors {
        let factors = try await mfa().allFactors
        return SecondFactors(
            passkey: factors.first { $0.type == factorPasskey }?.id,
            code: factors.first { $0.type == factorAuthenticator }?.id
        )
    }

    /// Asks this phone for the passkey. Throws when it proved nothing, and closing the sheet does.
    @MainActor
    func proveWithPasskey(
        factorId: String,
        auth: SettingsAuthClient = SettingsAuthClient(),
        ask: AskForPasskey = { try await Passkeys.use(optionsJson: $0) }
    ) async throws {
        let token = try await freshAccessToken()
        let challenge = try await auth.challengeWebauthn(
            accessToken: token,
            factorId: factorId,
            rpId: Passkeys.relyingPartyId,
            step: .use
        )
        guard let response = try await ask(challenge.optionsJson) else { throw CancellationError() }
        let session = try await auth.verifyWebauthn(
            accessToken: token,
            factorId: factorId,
            challengeId: challenge.challengeId,
            rpId: Passkeys.relyingPartyId,
            step: .use,
            responseJson: response
        )
        sessionStore.save(session.session)
    }
}
