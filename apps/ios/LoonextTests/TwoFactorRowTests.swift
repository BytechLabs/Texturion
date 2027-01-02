import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class TwoFactorRowTests: XCTestCase {
    private func picture(_ name: String, _ json: String, locale: String = "en") async throws {
        let mfa = try JSONDecoder().decode(MfaState.self, from: Data(json.utf8))
        try await keepPictures(name, height: 320, locale: locale) { _ in
            TwoFactorChoices(
                mfa: mfa,
                passkeysAvailable: true,
                onPasskey: {},
                onAuthenticator: {},
                onNewCodes: {},
                onTurnOff: {}
            )
        }
    }

    func testAPasskeyIsOfferedFirstAndCanBeAdded() async throws {
        try await picture("two-factor off", #"{"enrolled":false,"factors":[]}"#)
        try await picture("two-factor off french", #"{"enrolled":false,"factors":[]}"#, locale: "fr-CA")
        try await picture(
            "two-factor with the code app",
            #"{"enrolled":true,"factors":[{"id":"f1","type":"totp"}],"recovery_codes_remaining":10}"#
        )
    }
}
