import SwiftUI
import UIKit
import XCTest

@testable import Loonext

private actor RegistrationServer: HTTPClient {
    private let answers: [String: String]
    private var asked: [String] = []

    init(_ answers: [String: String]) {
        self.answers = answers
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        let route = "\(request.httpMethod ?? "GET") \(url.path)"
        asked.append(route)
        let answer = answers[route]
        let response = try XCTUnwrap(
            HTTPURLResponse(url: url, statusCode: answer == nil ? 404 : 200, httpVersion: nil, headerFields: nil)
        )
        return (Data((answer ?? "{}").utf8), response)
    }

    func hasAnswered(_ route: String) -> Bool {
        asked.contains(route)
    }
}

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
        XCTAssertNil(values.problem(shape(), locale: "en"))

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
        XCTAssertNil(values.problem(shape(hasTaxId: false), locale: "en"))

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
        XCTAssertEqual(values.problem(shape(), locale: "en")?.field, .ein)
        XCTAssertEqual(
            values.problem(shape(), locale: "fr-CA")?.message,
            AppStrings.translate("fr-CA", "settingsMore.enterEin")
        )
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
        DesignFonts.register()
        try await picture("register form", #"{"brand":null,"campaign":null}"#, waitsFor: "GET /v1/area-codes")
        try await picture(
            "register sent",
            #"""
            {"brand":{"id":"b","kind":"brand","status":"submitted","sole_proprietor":true},
            "campaign":{"id":"c","kind":"campaign","status":"draft"}}
            """#,
            waitsFor: "GET /v1/registration"
        )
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
        for (theme, scheme, style) in [
            ("light", ColorScheme.light, UIUserInterfaceStyle.light),
            ("dark", ColorScheme.dark, UIUserInterfaceStyle.dark),
        ] {
            let server = RegistrationServer([
                "GET /v1/company": companyJson,
                "GET /v1/registration": registration,
                "GET /v1/area-codes": #"{"data":[{"code":"512","country":"US","region":"Texas"}]}"#,
            ])
            let store = SessionStore(storage: InMemorySessionStorage())
            store.save(
                Session(
                    accessToken: "token",
                    refreshToken: "refresh",
                    expiresAt: Date().timeIntervalSince1970 + 3600,
                    userId: "u1",
                    email: "jo@harbourpainting.example"
                )
            )
            let page = NavigationStack {
                RegistrationView(graph: AppGraph(sessionStore: store, transport: server), companyId: "c1", me: me)
            }
            .environment(\.appLocale, "en")
            .environment(\.colorScheme, scheme)

            let bounds = CGRect(x: 0, y: 0, width: 390, height: 1400)
            let window = UIWindow(frame: bounds)
            window.overrideUserInterfaceStyle = style
            let host = UIHostingController(rootView: page)
            window.rootViewController = host
            window.isHidden = false
            host.view.frame = bounds
            host.view.layoutIfNeeded()

            var hasLoaded = await server.hasAnswered(route)
            var waits = 0
            while !hasLoaded, waits < 100 {
                try await Task.sleep(for: .milliseconds(50))
                hasLoaded = await server.hasAnswered(route)
                waits += 1
            }
            XCTAssertTrue(hasLoaded, "\(name) never asked for \(route)")
            try await Task.sleep(for: .milliseconds(400))

            let image = UIGraphicsImageRenderer(bounds: bounds).image { _ in
                XCTAssertTrue(host.view.drawHierarchy(in: bounds, afterScreenUpdates: true))
            }
            let attachment = XCTAttachment(image: image)
            attachment.name = "\(name) \(theme)"
            attachment.lifetime = .keepAlways
            add(attachment)
            window.isHidden = true
            window.rootViewController = nil
        }
    }
}
