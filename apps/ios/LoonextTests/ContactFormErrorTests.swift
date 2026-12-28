import SwiftUI
import UIKit
import XCTest

@testable import Loonext

@MainActor
final class ContactFormErrorTests: XCTestCase {
    /// A form with the reason under everything else in it.
    private struct TallForm<Reason: View>: View {
        @ViewBuilder let reason: Reason

        var body: some View {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 0) {
                        Color.clear.frame(height: 1200)
                        reason
                    }
                }
                .showsFormErrors(proxy)
            }
        }
    }

    private func scrolled(_ form: some View) async throws -> CGFloat {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 600))
        let host = UIHostingController(rootView: form)
        window.rootViewController = host
        window.isHidden = false
        host.view.layoutIfNeeded()
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1))
        return try XCTUnwrap(scrollView(in: host.view)).contentOffset.y
    }

    private func scrollView(in view: UIView) -> UIScrollView? {
        if let found = view as? UIScrollView { return found }
        for child in view.subviews {
            if let found = scrollView(in: child) { return found }
        }
        return nil
    }

    func testWhyAPressDidNotWorkScrollsIntoView() async throws {
        let offset = try await scrolled(TallForm { ContactFormError(text: "This number is taken.") })
        XCTAssertGreaterThan(offset, 500)
    }

    func testWhatIsWrongWithOneFieldMovesNothing() async throws {
        let offset = try await scrolled(TallForm { ContactFieldError(text: "Enter a number.") })
        XCTAssertLessThan(offset, 1)
    }
}
