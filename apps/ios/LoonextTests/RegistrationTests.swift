import SwiftUI
import XCTest

@testable import Loonext

/// Registering with US carriers without leaving the app.
@MainActor
final class RegistrationTests: XCTestCase {
    private let companyJson = """
    {"id":"c1","name":"Harbour Painting","country":"US","us_texting_enabled":true,"requested_area_code":"512",\
    "timezone":"America/Chicago","subscription_status":"active",\
    "created_at":"2026-12-24T00:00:00Z","updated_at":"2026-12-24T00:00:00Z"}
    """

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }

    private func values(_ registration: String = #"{"brand":null,"campaign":null}"#) throws -> RegistrationValues {
        RegistrationValues(
            company: try decode(CompanyView.self, companyJson),
            registration: try decode(RegistrationDetailPair.self, registration),
            yourName: "Jo Painter"
        )
    }

    private func shape(hasTaxId: Bool = true, hasTextingPart: Bool = true) -> RegistrationShape {
        RegistrationShape(
            hasBusinessPart: true, hasTextingPart: hasTextingPart, hasTaxId: hasTaxId, country: "US"
        )
    }

    private func fillAddress(_ values: inout RegistrationValues) {
        values[.email] = "jo@example.test"
        values[.street] = "1 Main St"
        values[.city] = "Austin"
        values[.state] = "Texas"
        values[.postalCode] = "78701"
    }

    private func part(_ name: String, _ payload: JSONValue) throws -> [String: JSONValue] {
        try XCTUnwrap(payload.objectValue?[name]?.objectValue, "no \(name) in the request")
    }

    // MARK: - What is sent

    func testABusinessWithAnEinTypesOnlyWhatTheAppCantKnow() throws {
        var values = try values()
        values[.companyName] = " Harbour Painting LLC "
        values[.ein] = "12-3456789"
        values[.phone] = "512 555 0100"
        fillAddress(&values)
        XCTAssertNil(values.problems(shape(), locale: "en").first)

        let business = try part("brand", values.payload(shape()))
        XCTAssertEqual(business["displayName"], .string("Harbour Painting"))
        XCTAssertEqual(business["companyName"], .string("Harbour Painting LLC"))
        XCTAssertEqual(business["vertical"], .string("PROFESSIONAL"))
        XCTAssertEqual(business["country"], .string("US"))
        XCTAssertNil(business["firstName"], "a tax number and a person's name are refused together")
        XCTAssertNil(business["website"], "a blank website is not a web address")
        let texts = try part("campaign", values.payload(shape()))
        XCTAssertEqual(texts["sample1"]?.stringValue?.hasPrefix("Hi, it's Harbour Painting."), true)
    }

    func testOnePersonWithoutAnEinGivesOnePhoneNumber() throws {
        var values = try values()
        values[.mobilePhone] = "512 555 0100"
        fillAddress(&values)
        XCTAssertNil(values.problems(shape(hasTaxId: false), locale: "en").first)

        let business = try part("brand", values.payload(shape(hasTaxId: false)))
        XCTAssertEqual(business["firstName"], .string("Jo"))
        XCTAssertEqual(business["lastName"], .string("Painter"))
        XCTAssertEqual(business["mobilePhone"], .string("+15125550100"))
        XCTAssertEqual(business["phone"], .string("+15125550100"))
        XCTAssertNil(business["ein"])
        XCTAssertNil(business["companyName"])
    }

    func testAWebsiteTypedWithoutHttpsIsCompleted() throws {
        var values = try values()
        values[.website] = "harbourpainting.example"
        XCTAssertEqual(
            try part("brand", values.payload(shape()))["website"], .string("https://harbourpainting.example")
        )
    }

    func testAMissingAnswerIsNamedForItsFieldInTheirLanguage() throws {
        var values = try values()
        values[.companyName] = "Harbour Painting LLC"
        XCTAssertEqual(values.problems(shape(), locale: "en").first?.field, .ein)
        XCTAssertEqual(
            values.problems(shape(), locale: "fr-CA").first?.message,
            AppStrings.translate("fr-CA", "apiRefusals.registrationEin")
        )
    }

    func testEveryWrongFieldIsNamedAtOnceInTheOrderTheyAreDrawn() throws {
        var values = try values()
        values[.companyName] = "Harbour Painting LLC"
        fillAddress(&values)
        values[.ein] = "1234-567"
        values[.phone] = "555 0100"
        values[.postalCode] = "7870"
        values[.sample1] = "Hi"
        XCTAssertEqual(
            values.problems(shape(), locale: "en").map(\.field),
            [.ein, .phone, .postalCode, .sample1]
        )
    }

    func testADetailCarriersWouldTurnDownIsNamedBeforeItIsSent() throws {
        let canada = RegistrationShape(hasBusinessPart: true, hasTextingPart: true, hasTaxId: true, country: "CA")
        func wrongField(_ shape: RegistrationShape, _ change: (inout RegistrationValues) -> Void) throws -> RegistrationField? {
            var values = try values()
            values[.companyName] = "Harbour Painting LLC"
            values[.ein] = "12 3456789"
            values[.phone] = "(512) 555-0100"
            fillAddress(&values)
            change(&values)
            return values.problems(shape, locale: "en").first?.field
        }
        XCTAssertNil(try wrongField(shape()) { $0[.postalCode] = "78701-1234" })
        XCTAssertEqual(try wrongField(shape()) { $0[.ein] = "1234-ABCD" }, .ein)
        XCTAssertEqual(try wrongField(shape()) { $0[.phone] = "555-0100-00" }, .phone)
        XCTAssertEqual(try wrongField(shape()) { $0[.postalCode] = "7870" }, .postalCode)
        XCTAssertEqual(try wrongField(canada) { _ in }, .postalCode)
        XCTAssertNil(try wrongField(canada) { values in
            values[.ein] = "123456789 RT0001"
            values[.postalCode] = "l3y 1a1"
        })
    }

    func testAFixKeepsWhatWasSentBefore() throws {
        let values = try values(#"""
        {"brand":{"id":"b","kind":"brand","status":"rejected","data":{"displayName":"Harbour",
        "vertical":"CONSTRUCTION","ein":"12-3456789","website":""}},"campaign":null}
        """#)
        XCTAssertEqual(values[.displayName], "Harbour")
        XCTAssertEqual(values[.vertical], "CONSTRUCTION")
        XCTAssertEqual(values[.ein], "12-3456789")
        XCTAssertEqual(values[.firstName], "Jo")
    }

    func testWhatCanStillBeFilledIn() throws {
        func detail(_ status: String) throws -> RegistrationDetail {
            try decode(RegistrationDetail.self, #"{"id":"b","kind":"brand","status":"\#(status)"}"#)
        }
        XCTAssertTrue(registrationEditable(nil))
        XCTAssertTrue(registrationEditable(try detail("draft")))
        XCTAssertTrue(registrationEditable(try detail("rejected")))
        XCTAssertFalse(registrationEditable(try detail("submitted")))
        XCTAssertFalse(registrationEditable(try detail("approved")))
    }

    // MARK: - Pictures

    func testThePageInBothThemes() async throws {
        try await picture("register form", #"{"brand":null,"campaign":null}"#, waitsFor: "GET /v1/area-codes")
        try await picture(
            "register sent",
            #"""
            {"brand":{"id":"b","kind":"brand","status":"submitted","submitted_at":"2026-12-24T17:00:00Z"},
            "campaign":{"id":"c","kind":"campaign","status":"draft"}}
            """#,
            waitsFor: "GET /v1/registration"
        )
        try await picture(
            "register waiting for the code",
            #"""
            {"brand":{"id":"b","kind":"brand","status":"submitted","sole_proprietor":true,
            "data":{"mobilePhone":"+15125550100"}},
            "campaign":{"id":"c","kind":"campaign","status":"draft"}}
            """#,
            waitsFor: "GET /v1/registration"
        )
        try await picture(
            "register stopped",
            #"""
            {"brand":{"id":"b","kind":"brand","status":"approved"},
            "campaign":{"id":"c","kind":"campaign","status":"suspended","rejection_reason":"Too many opt-outs"}}
            """#,
            waitsFor: "GET /v1/registration"
        )
    }

    // MARK: - What a number waits on

    func testTheTopOfTheAppNamesTheNumberAndWhatToDo() throws {
        let company = try decode(CompanyView.self, companyJson.replacingOccurrences(
            of: #""country":"US","#,
            with: #""country":"US","needs_you":{"kind":"transfer_rejected","number":"+14155550123"},"#
        ))
        let need = try XCTUnwrap(company.needs_you)
        XCTAssertEqual(
            numberNeedWords(need, locale: "en")?.message,
            "(415) 555-0123 can't move yet"
        )
        XCTAssertEqual(numberNeedWords(need, locale: "fr-CA")?.action, "Corriger")
        XCTAssertNil(numberNeedWords(NumberNeed(kind: "something_new"), locale: "en"))
        XCTAssertNil(try decode(CompanyView.self, companyJson).needs_you)
    }

    func testAPaymentThatFailedIsNamedToSomebodyWhoCanPayItBeforeANumber() throws {
        let paid = try decode(CompanyView.self, companyJson)
        var unpaid = try decode(
            CompanyView.self, companyJson.replacingOccurrences(of: #""active""#, with: #""past_due""#)
        )
        XCTAssertNil(whatNeedsYou(paid, role: MemberRole.owner))
        XCTAssertNil(whatNeedsYou(unpaid, role: MemberRole.member))
        let need = try XCTUnwrap(whatNeedsYou(unpaid, role: MemberRole.owner))
        XCTAssertEqual(numberNeedWords(need, locale: "en")?.message, "Payment failed, texts are paused")
        unpaid.needs_you = NumberNeed(kind: "transfer_rejected")
        XCTAssertEqual(whatNeedsYou(unpaid, role: MemberRole.owner)?.kind, paymentFailed)
        XCTAssertEqual(whatNeedsYou(unpaid, role: MemberRole.member)?.kind, "transfer_rejected")
    }

    func testTheSettingsListSaysWhatNeedsSomebody() async throws {
        let stopped = companyJson.replacingOccurrences(
            of: #""timezone""#,
            with: #""needs_you":{"kind":"registration_suspended"},"registration":{"completion_step":null},"timezone""#
        )
        let me = Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [
                Membership(company_id: "c1", name: "Harbour Painting", role: "owner", subscription_status: "active"),
            ],
            email_state: nil,
            company: nil
        )
        for (name, company) in [
            ("settings needs you", stopped),
            ("settings unpaid", companyJson.replacingOccurrences(of: #""active""#, with: #""past_due""#)),
        ] {
            XCTAssertNotNil(whatNeedsYou(try decode(CompanyView.self, company), role: MemberRole.owner), name)
            try await keepPictures(
                name, height: 844, answers: ["GET /v1/company": company], until: "GET /v1/company"
            ) { server in
                SettingsHome(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "c1", me: me,
                    onSignOut: {}
                )
            }
        }
    }

    private func picture(_ name: String, _ registration: String, waitsFor route: String) async throws {
        let me = Me(
            user_id: "u1",
            display_name: "Jo Painter",
            memberships: [
                Membership(company_id: "c1", name: "Harbour Painting", role: "owner", subscription_status: "active"),
            ],
            email_state: nil,
            company: nil
        )
        try await keepPictures(
            name,
            height: 1400,
            answers: [
                "GET /v1/company": companyJson,
                "GET /v1/registration": registration,
                "GET /v1/area-codes": #"{"data":[{"code":"512","country":"US","region":"Texas"}]}"#,
            ],
            until: route
        ) { server in
            NavigationStack {
                RegistrationView(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server), companyId: "c1", me: me
                )
            }
        }
    }
}
