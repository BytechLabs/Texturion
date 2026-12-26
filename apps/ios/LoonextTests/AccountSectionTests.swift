import SwiftUI
import XCTest

@testable import Loonext

/// Settings, Account: pictures of the page and of the two forms, and what its rows do.
@MainActor
final class AccountSectionTests: XCTestCase {
    private let authenticatorOn = #"""
    {"factors":[{"id":"f1","type":"totp","name":"Phone","created_at":"2026-08-01T00:00:00Z"}],
    "enrolled":true,"recovery_codes_remaining":0,"aal":"aal2"}
    """#
    private let noSecondStep = #"{"factors":[],"enrolled":false,"recovery_codes_remaining":0,"aal":"aal1"}"#

    // MARK: - Pictures

    func testThePageInBothThemes() async throws {
        try await page("account page", role: MemberRole.member)
        try await page("account page owner", role: MemberRole.owner)
    }

    func testThePasswordFormInBothThemes() async throws {
        try await keepPictures("account password form", height: 420) { server in
            AccountPasswordSheet(scope: scope(server, role: MemberRole.member), onDismiss: {})
                .background(BrandColor.canvas)
        }
    }

    func testTwoFactorTurnedOnInBothThemes() async throws {
        try await signingIn("account two factor on", mfa: authenticatorOn)
    }

    // MARK: - Profile

    func testSaveIsOfferedOnlyForADifferentNameOfTheRightLength() {
        XCTAssertNil(nameToSave("Jo Painter", saved: "Jo Painter"))
        XCTAssertNil(nameToSave("  Jo Painter ", saved: "Jo Painter"), "spaces around it change nothing")
        XCTAssertNil(nameToSave("   ", saved: "Jo Painter"))
        XCTAssertNil(nameToSave(String(repeating: "a", count: 81), saved: "Jo Painter"))
        XCTAssertEqual(nameToSave(" Jo Birch ", saved: "Jo Painter"), "Jo Birch")
        XCTAssertEqual(nameToSave(String(repeating: "a", count: 80), saved: "Jo Painter")?.count, 80)
    }

    func testTheChosenLanguageIsShownAndSent() async throws {
        let store = try languageStore()
        let server = AnsweringServer(["PATCH /v1/me": "{}"])
        let api = AppGraph(sessionStore: signedInStore(), transport: server).meApi

        let savedFrench = await saveReadingLanguage(MessageLocale.frCA, api: api, store: store)
        XCTAssertTrue(savedFrench)
        XCTAssertEqual(store.resolved, MessageLocale.frCA)

        let savedPhone = await saveReadingLanguage(nil, api: api, store: store)
        XCTAssertTrue(savedPhone)
        XCTAssertEqual(store.resolved, MessageLocale.en, "back to the phone's own language")

        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["PATCH /v1/me", "PATCH /v1/me"])
        XCTAssertEqual(sent.first?.body, JSONValue.object(["locale": .string("fr-CA")]))
        XCTAssertEqual(sent.last?.body, JSONValue.object(["locale": .null]))
    }

    func testALanguageTheServerDidNotSaveIsPutBack() async throws {
        let store = try languageStore()
        store.setUserLocale(MessageLocale.en)
        let api = AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).meApi

        let saved = await saveReadingLanguage(MessageLocale.frCA, api: api, store: store)

        XCTAssertFalse(saved)
        XCTAssertEqual(store.userLocale, MessageLocale.en)
    }

    // MARK: - Signing in

    func testAServerThatDoesNotSayIsReadAsAPasswordAccount() throws {
        let me = try decode(#"{"user_id":"u1","display_name":"Jo","memberships":[]}"#)
        XCTAssertTrue(me.has_password)
        XCTAssertEqual(me.linked_accounts, [])
    }

    func testTheWaysInAreReadFromTheServer() throws {
        let me = try decode(
            #"{"user_id":"u1","display_name":"Jo","memberships":[],"has_password":false,"linked_accounts":["google"]}"#
        )
        XCTAssertFalse(me.has_password)
        XCTAssertEqual(me.linked_accounts, ["google"])
    }

    // MARK: - Deleting the account

    func testAnOwnerIsToldWhatToDoFirst() throws {
        XCTAssertEqual(ownedWorkspaceNames(person(role: MemberRole.member)), [])
        XCTAssertEqual(ownedWorkspaceNames(person(role: MemberRole.owner)), ["Harbour Painting"])
        XCTAssertEqual(
            ownershipNote(["Harbour Painting"], "en"),
            "You own Harbour Painting. To delete your account, first give it to a teammate or close it."
        )
        XCTAssertTrue(
            ownershipNote(["Harbour Painting", "Birch Decks"], "fr-CA")
                .hasPrefix("Harbour Painting et Birch Decks vous appartiennent.")
        )

        // One row for everybody, and what it opens depends on what they own.
        let row = try rowSource()
        XCTAssertEqual(row.components(separatedBy: "asking = true").count - 1, 1)
        let withoutWorkspaces = try XCTUnwrap(row.range(of: "if owned.isEmpty {"))
        let withWorkspaces = try XCTUnwrap(
            row.range(of: "} else {", range: withoutWorkspaces.upperBound ..< row.endIndex)
        )
        XCTAssertTrue(
            row[withoutWorkspaces.upperBound ..< withWorkspaces.lowerBound].contains("DeleteAccountSheet(")
        )
        XCTAssertTrue(row[withWorkspaces.upperBound...].contains("ownerFirst(owned)"))
    }

    func testTheWordToTypeIsInTheReadersLanguage() {
        XCTAssertTrue(isDeleteWord("delete", "en"))
        XCTAssertTrue(isDeleteWord(" Delete ", "en"))
        XCTAssertFalse(isDeleteWord("", "en"))
        XCTAssertFalse(isDeleteWord("supprimer", "en"))
        XCTAssertTrue(isDeleteWord("Supprimer", "fr-CA"))
        XCTAssertFalse(isDeleteWord("delete", "fr-CA"))
    }

    func testDeletingIsOneDialogThatWaitsForTheWord() throws {
        let row = try rowSource()
        XCTAssertEqual(row.components(separatedBy: "ConfirmSheet(").count - 1, 1)
        XCTAssertFalse(row.contains(".confirmDialog("), "a second question after the first")
        XCTAssertTrue(row.contains("confirmEnabled: isDeleteWord(typed, appLocale)"))
    }

    // MARK: - Fixtures

    private func rowSource() throws -> String {
        let url = try UiPatternScan.sourceRoot()
            .appendingPathComponent("Features/Settings/DeleteAccountRow.swift")
        return UiPatternScan.stripComments(try String(contentsOf: url, encoding: .utf8))
    }

    /// A store of its own, on a phone set to English, so the app's language is left alone.
    private func languageStore() throws -> UiLocaleStore {
        let suite = "account-section-tests"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defaults.removePersistentDomain(forName: suite)
        return UiLocaleStore(defaults: defaults, deviceTag: "en-CA")
    }

    private func decode(_ json: String) throws -> Me {
        try JSONDecoder().decode(Me.self, from: Data(json.utf8))
    }

    private func person(role: String) -> Me {
        Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [
                Membership(
                    company_id: "c1", name: "Harbour Painting", role: role, subscription_status: "active"
                ),
            ],
            email_state: nil,
            has_password: true,
            linked_accounts: ["google"],
            company: nil
        )
    }

    private func scope(_ server: AnsweringServer, role: String) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: person(role: role),
            role: role,
            showMessage: { _ in }
        )
    }

    private func page(_ name: String, role: String) async throws {
        let answers = [
            "GET /v1/mfa": noSecondStep,
            "GET /v1/calendar/feed":
                #"{"active":true,"created_at":"2026-08-01T00:00:00Z","last_read_at":null}"#,
        ]
        try await keepPictures(name, height: 1240, answers: answers, until: "GET /v1/calendar/feed") { server in
            VStack(spacing: 0) {
                AccountSectionView(
                    scope: scope(server, role: role),
                    workspaceName: "Harbour Painting",
                    onSignOut: {},
                    onChangeOwner: {},
                    onCloseWorkspace: {}
                )
                Spacer()
            }
            .padding(.vertical, 10)
            .background(BrandColor.canvas)
        }
    }

    private func signingIn(_ name: String, mfa: String) async throws {
        try await keepPictures(
            name, height: 640, answers: ["GET /v1/mfa": mfa], until: "GET /v1/mfa"
        ) { server in
            VStack(spacing: 0) {
                SigningInCard(scope: scope(server, role: MemberRole.member))
                Spacer()
            }
            .padding(.vertical, 10)
            .background(BrandColor.canvas)
        }
    }
}
