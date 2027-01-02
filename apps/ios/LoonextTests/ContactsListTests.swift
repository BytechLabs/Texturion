import SwiftUI
import XCTest

@testable import Loonext

/// The list of contacts and what opens from it, in both themes.
@MainActor
final class ContactsListTests: XCTestCase {
    private func contact(changedBy: String) throws -> Contact {
        let json = """
        {"id":"1","phone_e164":"+14155550104","name":" ","created_at":"2026-07-01T00:00:00Z",\
        "updated_at":"2026-07-01T00:00:00Z","updated_by_user_id":\(changedBy)}
        """
        return try JSONDecoder().decode(Contact.self, from: Data(json.utf8))
    }

    /// The server answers a new number and one it already had the same way, apart from who changed it.
    func testAnAnswerSaysWhetherTheNumberWasAlreadyHere() throws {
        XCTAssertFalse(try contact(changedBy: "null").wasAlreadyHere)
        XCTAssertTrue(try contact(changedBy: #""u1""#).wasAlreadyHere)
        XCTAssertEqual(try contact(changedBy: "null").displayName, "(415) 555-0104")
    }

    private func mutations(_ server: AnsweringServer) -> ContactMutations {
        let store = signedInStore()
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: server)
        return ContactMutations(api: api, multipart: MultipartClient(api: api, sessionStore: store))
    }

    private var tags: [Tag] {
        get throws {
            let json = """
            [{"id":"1","name":"Referral","color":null},{"id":"2","name":"Repeat customer","color":null},\
            {"id":"3","name":"VIP","color":null}]
            """
            return try JSONDecoder().decode([Tag].self, from: Data(json.utf8))
        }
    }

    func testTheListInBothThemes() async throws {
        try await keepPictures("contacts", height: 1300) { _ in contactsListFixture() }
        try await keepPictures("contacts french", width: 360, height: 800, locale: MessageLocale.frCA) { _ in
            contactsListFixture()
        }
        try await keepPictures("contacts in large text", height: 844) { _ in
            contactsListFixture().environment(\.dynamicTypeSize, .accessibility2)
        }
        try await keepPictures("contacts with a tag", height: 500) { _ in
            contactsListFixture(tag: "Repeat customer")
        }
        try await keepPictures("contacts by activity", height: 844) { _ in
            contactsListFixture(sort: "recent")
        }
    }

    func testAnOrderOtherThanByNameIsSaidAndCanBeTakenAway() throws {
        XCTAssertNil(contactSortChip(ContactsApi.defaultSort, locale: MessageLocale.en) {})
        XCTAssertNil(contactSortChip("something else", locale: MessageLocale.en) {})
        var isRemoved = false
        let chip = try XCTUnwrap(contactSortChip("added", locale: MessageLocale.en) { isRemoved = true })
        XCTAssertEqual(chip.label, "Recently added")
        XCTAssertEqual(chip.removeLabel, "Stop sorting by Recently added")
        chip.onRemove()
        XCTAssertTrue(isRemoved)
    }

    func testANewContactInBothThemes() async throws {
        try await keepPictures("new contact", height: 844) { server in
            CreateContactSheet(mutations: self.mutations(server), companyId: "c1", prefillPhone: "") { _ in }
        }
    }

    func testPickingInBothThemes() async throws {
        let everyone = contactsForPicturesFixture()
        let picked = everyone.filter { ["0101", "0103"].contains($0.id) }
        let tags = try self.tags
        try await keepPictures("contacts picking", height: 844) { server in
            contactsListFixture(picked: Set(picked.map(\.id)))
                .selectionBar(isShown: true) {
                    ContactSelectionBar(
                        mutations: self.mutations(server),
                        deletion: RecordDeletionRepository(
                            api: ApiClient(sessionStore: signedInStore(), auth: SupabaseAuth(), transport: server)
                        ),
                        companyId: "c1",
                        picked: picked,
                        shownCount: everyone.count,
                        tags: tags,
                        role: MemberRole.owner,
                        isExporting: false,
                        actionsForOne: { _ in [] },
                        onActionForOne: { _, _ in },
                        onSelectAll: {},
                        onClear: {},
                        onExport: {},
                        onMerge: { _ in },
                        onChanged: {},
                        onNotice: { _, _ in }
                    )
                }
        }
    }

    func testTheFilterInBothThemes() async throws {
        let tags = try self.tags
        try await keepPictures("contacts filter", height: 640) { _ in
            ContactFilterSheet(
                sort: "recent",
                onSortChange: { _ in },
                defs: [],
                tags: tags,
                active: nil,
                onChange: { _ in },
                activeTag: "2",
                onTagChange: { _ in }
            )
        }
    }

    func testTheMergeInBothThemes() async throws {
        try await keepPictures("contacts merge", height: 460) { server in
            MergeContactsSheet(
                mutations: self.mutations(server),
                companyId: "c1",
                pair: DuplicatePair(
                    contact_a: "0104", name_a: "Dana Reyes", phone_a: "+14155550104",
                    contact_b: "0105", name_b: "Dana Reyes", phone_b: "+14155550105", reason: ""
                ),
                contacts: contactsForPicturesFixture(),
                onMerged: { _, _ in }
            )
        }
    }

    func testTheImportInBothThemes() async throws {
        try await keepPictures("contacts import", height: 420) { _ in
            ContactImportStartSheet { _ in }
        }
        let review = ContactColumns.review(
            """
            Mobile,Full name,Client type,Street address,DNC,
            +14155550101,Aaron Whitfield,Condo board,12 King St W,,ask for the side door
            +14155550102,Carmen Ortiz,Homeowner,90 Elm Ave,yes,
            +14155550103,Priya Nair,Homeowner,4 Lake Rd,,
            """
        )
        try await keepPictures("contacts import columns", height: 900) { _ in
            ContactImportConsentSheet(
                candidate: ContactImportCandidate(
                    kind: .csv, fileName: "customers.csv", bytes: Data(), columns: review.columns
                ),
                onConfirm: { _ in }
            )
        }
        let cards = VCardProperties.scan(
            """
            BEGIN:VCARD
            FN:Aaron Whitfield
            TEL;TYPE=CELL:+14155550101
            NOTE:Ask for the side door
            CATEGORIES:Condo board
            BDAY:1980-04-02
            URL:https://example.com
            X-STATUS:active
            END:VCARD
            """
        )
        try await keepPictures("contacts import cards", height: 844) { _ in
            ContactImportConsentSheet(
                candidate: ContactImportCandidate(
                    kind: .vcard, fileName: "contacts.vcf", bytes: Data(), properties: cards
                ),
                onConfirm: { _ in }
            )
        }
    }

    func testTheResultInBothThemes() async throws {
        let json = """
        {"imported":41,"updated":3,"skipped":3,"errors":[{"row":7,"reason":"no phone number"},\
        {"row":12,"reason":"invalid phone: 555-01"},{"row":20,"reason":"duplicate phone in file: +14155550101"}],\
        "consent_refused":2,"consent_refusals":[{"row":3,"reason":"already opted out: +14155550109"},\
        {"row":9,"reason":"already opted out: +14155550114"}]}
        """
        let report = ImportReport(
            kind: .csv,
            result: try JSONDecoder().decode(ImportResult.self, from: Data(json.utf8)),
            names: [3: "Hugo Marchand", 7: "Priya Nair", 12: "Theo Lambert"]
        )
        for (name, locale) in [
            ("contacts import result", MessageLocale.en), ("contacts import result french", MessageLocale.frCA),
        ] {
            try await keepPictures(name, height: 620) { _ in
                ImportReportSheet(report: report).environment(\.appLocale, locale)
            }
        }
    }
}
