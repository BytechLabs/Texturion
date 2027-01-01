import SwiftUI
import UIKit
import XCTest

@testable import Loonext

/// Answers each route with its JSON, anything else with a 404, and remembers what was sent.
/// A route given with its query is the answer to that query alone, and one followed by `?*`
/// and a part of a query the answer to every query that holds the part.
actor AnsweringServer: HTTPClient {
    struct Sent: Sendable {
        let route: String
        let body: JSONValue?
    }

    private var answers: [String: String]
    private var statuses: [String: Int] = [:]
    private(set) var sent: [Sent] = []

    init(_ answers: [String: String]) {
        self.answers = answers
    }

    func answer(_ route: String, status: Int = 200, with body: String) {
        answers[route] = body
        statuses[route] = status
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        let method = request.httpMethod ?? "GET"
        let query = method == "GET" ? "" : url.query.map { "?\($0)" } ?? ""
        let body = try request.httpBody.map { try JSONDecoder().decode(JSONValue.self, from: $0) }
        sent.append(Sent(route: "\(method) \(url.path)\(query)", body: body))
        let route = "\(method) \(url.path)"
        let answer = url.query.flatMap { answered(route, asking: $0) } ?? answers[route]
        let status = answer == nil ? 404 : statuses[route] ?? 200
        let response = try XCTUnwrap(
            HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)
        )
        return (Data((answer ?? "{}").utf8), response)
    }

    private func answered(_ route: String, asking query: String) -> String? {
        if let exact = answers["\(route)?\(query)"] { return exact }
        let start = "\(route)?*"
        return answers.first { $0.key.hasPrefix(start) && query.contains($0.key.dropFirst(start.count)) }?.value
    }

    func hasAnswered(_ route: String) -> Bool {
        sent.contains { $0.route == route }
    }
}

func signedInStore() -> SessionStore {
    let store = SessionStore(storage: InMemorySessionStorage())
    store.save(
        Session(
            accessToken: "token",
            refreshToken: "refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600,
            userId: "u1",
            email: "jo@example.test"
        )
    )
    return store
}

extension XCTestCase {
    /// Keeps a light and a dark picture of a screen, taken once the server has answered `lastRequest`
    /// and `settle` has passed.
    @MainActor
    func keepPictures<Screen: View>(
        _ name: String,
        width: CGFloat = 390,
        height: CGFloat,
        locale: String = "en",
        answers: [String: String] = [:],
        until lastRequest: String? = nil,
        settle: Duration = .milliseconds(400),
        @ViewBuilder screen: (AnsweringServer) -> Screen
    ) async throws {
        DesignFonts.register()
        // Times and errors read the app's own setting, not the environment.
        UiLocaleStore.shared.setUserLocale(locale)
        defer { UiLocaleStore.shared.setUserLocale(nil) }
        for (theme, scheme, style) in [
            ("light", ColorScheme.light, UIUserInterfaceStyle.light),
            ("dark", ColorScheme.dark, UIUserInterfaceStyle.dark),
        ] {
            let server = AnsweringServer(answers)
            let page = screen(server)
                .appFont()
                .tint(BrandColor.olive)
                .environment(\.appLocale, locale)
                .environment(\.locale, UiLocale.platformLocale(locale))
                .environment(\.colorScheme, scheme)
                // A picture is of the screen at rest, not of something still sliding in.
                .transaction { change in
                    change.animation = nil
                    change.disablesAnimations = true
                }

            let bounds = CGRect(x: 0, y: 0, width: width, height: height)
            let window = UIWindow(frame: bounds)
            window.overrideUserInterfaceStyle = style
            let host = UIHostingController(rootView: page)
            window.rootViewController = host
            // What a sheet paints behind its content. Without it the dark ones are white.
            host.view.backgroundColor = .systemBackground.resolvedColor(with: UITraitCollection(userInterfaceStyle: style))
            window.isHidden = false
            host.view.frame = bounds
            host.view.layoutIfNeeded()

            if let lastRequest {
                var hasLoaded = await server.hasAnswered(lastRequest)
                var waits = 0
                while !hasLoaded, waits < 100 {
                    try await Task.sleep(for: .milliseconds(50))
                    hasLoaded = await server.hasAnswered(lastRequest)
                    waits += 1
                }
                XCTAssertTrue(hasLoaded, "\(name) never asked for \(lastRequest)")
            }
            try await Task.sleep(for: settle)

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
