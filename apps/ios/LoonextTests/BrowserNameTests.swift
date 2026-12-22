import XCTest

@testable import Loonext

private let webkit = "AppleWebKit/537.36 (KHTML, like Gecko)"
private let windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
private let mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"
private let iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"
private let android = "Mozilla/5.0 (Linux; Android 14; SM-S918B)"

/// The same user agents as the web's `browser-name.test.ts`.
final class BrowserNameTests: XCTestCase {
    func testNamesTheBrowserAndTheSystemItRunsOn() {
        let named = [
            ("\(windows) \(webkit) Chrome/140.0.0.0 Safari/537.36",
             "Chrome on Windows"),
            ("\(windows) \(webkit) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
             "Edge on Windows"),
            ("\(mac) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
             "Safari on Mac"),
            ("\(iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
             "Safari on iPhone"),
            ("\(iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1",
             "Chrome on iPhone"),
            ("\(android) \(webkit) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
             "Samsung Internet on Android"),
            ("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
             "Firefox on Linux"),
        ]
        for (userAgent, name) in named {
            XCTAssertEqual(browserOnSystem(userAgent), name)
        }
        XCTAssertEqual(browserOnSystem(named[0].0, locale: MessageLocale.frCA), "Chrome sur Windows")
    }

    func testNamesNothingItCannotRead() {
        XCTAssertNil(browserOnSystem("curl/8.5.0"))
        XCTAssertNil(browserOnSystem(""))
    }
}
