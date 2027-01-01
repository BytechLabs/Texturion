import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of one contact: with everything filled in, with nothing, opted out and blocked,
/// with its lists open, and the form behind Edit.
@MainActor
final class ContactPagePicturesTests: XCTestCase {
    private func keepPage(
        _ name: String, contactId: String = A11yFixtureData.contactId, place: ContactPlace? = nil,
        role: String = MemberRole.owner,
        width: CGFloat = 390, height: CGFloat = 844, locale: String = MessageLocale.en
    ) async throws {
        try await keepPictures(
            "contact \(name)", width: width, height: height, locale: locale, settle: .seconds(2)
        ) { _ in
            A11yContactSurface(contactId: contactId, place: place, role: role)
        }
    }

    func testEverythingFilledIn() async throws {
        try await keepPage("page", height: 1500)
        try await keepPage("page french", width: 360, height: 1500, locale: MessageLocale.frCA)
    }

    /// Nothing to change, and no text or call they may not make (D335).
    func testToRead() async throws {
        try await keepPage("to read", role: MemberRole.readOnly, height: 1500)
        try await keepPage("to read with nothing filled in", contactId: A11yFixtureData.bareContactId, role: MemberRole.readOnly)
    }

    func testNothingFilledIn() async throws {
        try await keepPage("with nothing filled in", contactId: A11yFixtureData.bareContactId)
    }

    func testOptedOutAndBlocked() async throws {
        try await keepPage("opted out and blocked", contactId: A11yFixtureData.blockedContactId)
        try await keepPage(
            "opted out and blocked french", contactId: A11yFixtureData.blockedContactId,
            width: 360, height: 800, locale: MessageLocale.frCA
        )
    }

    func testOptedOutByATeammateInAnotherTimeZone() async throws {
        try await keepPage("opted out by hand", contactId: A11yFixtureData.farContactId)
        try await keepPage(
            "opted out by hand french", contactId: A11yFixtureData.farContactId,
            width: 360, height: 800, locale: MessageLocale.frCA
        )
    }

    func testAListOpen() async throws {
        try await keepPage("calls open", place: .calls, height: 2200)
        try await keepPage("conversations open", place: .conversations, height: 1700)
        try await keepPage("what happened open french", place: .activity, height: 1700, locale: MessageLocale.frCA)
    }

    func testTheEditForm() async throws {
        let contact = try decode(Contact.self, "/v1/contacts/\(A11yFixtureData.contactId)")
        let questions = try decode(ContactFieldsResponse.self, "/v1/contact-fields")
        let tags = try decode(Page<Tag>.self, "/v1/tags")
        for (name, width, locale) in [
            ("contact edit", CGFloat(390), MessageLocale.en),
            ("contact edit french", CGFloat(360), MessageLocale.frCA),
        ] {
            try await keepPictures(name, width: width, height: 1700, locale: locale) { server in
                let store = signedInStore()
                let api = ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: server)
                ContactEditSheet(
                    mutations: ContactMutations(
                        api: api, multipart: MultipartClient(api: api, sessionStore: store)
                    ),
                    companyId: A11yFixtureData.companyId,
                    contact: contact,
                    fields: questions.data,
                    workspaceTags: tags.data,
                    companyLocale: MessageLocale.en,
                    consent: consentLine(
                        consentSource: contact.consent_source, consentAt: contact.consent_at,
                        consentAttestedBy: nil, memberName: { _ in nil }, locale: locale
                    ),
                    place: nil,
                    onChanged: {},
                    onNewTag: {},
                    onDone: {}
                )
            }
        }
    }

    private func decode<Answer: Decodable>(_ type: Answer.Type, _ path: String) throws -> Answer {
        let body = try XCTUnwrap(A11yFixtureData.body(path: path, query: ""))
        return try JSONDecoder().decode(type, from: Data(body.utf8))
    }
}
