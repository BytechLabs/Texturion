import Foundation
import SwiftUI
import UIKit
import XCTest

@testable import Loonext

/// #540 — real pixels for the iOS dashboard, produced by the simulator test host.
///
/// This is deliberately not a golden-image test. The assertions keep the harness
/// honest (the view laid out, scrolled, changed size for Dynamic Type, and painted
/// more than a flat background); the kept XCTAttachments are for a person to look
/// at. Font rasterisation changing with an Xcode image must not turn visual review
/// into approving a regenerated baseline without looking.
@MainActor
final class DashboardScreenshotTests: XCTestCase {
    private struct Variant {
        let name: String
        let interfaceStyle: UIUserInterfaceStyle
        let contentSize: UIContentSizeCategory
        let colorScheme: ColorScheme
        let dynamicTypeSize: DynamicTypeSize
    }

    private struct RenderResult {
        let contentHeight: CGFloat
        let pageCount: Int
    }

    private let variants = [
        Variant(
            name: "light-normal",
            interfaceStyle: .light,
            contentSize: .large,
            colorScheme: .light,
            dynamicTypeSize: .large
        ),
        Variant(
            name: "dark-normal",
            interfaceStyle: .dark,
            contentSize: .large,
            colorScheme: .dark,
            dynamicTypeSize: .large
        ),
        Variant(
            name: "light-accessibility",
            interfaceStyle: .light,
            contentSize: .accessibilityExtraExtraExtraLarge,
            colorScheme: .light,
            dynamicTypeSize: .accessibility5
        ),
        Variant(
            name: "dark-accessibility",
            interfaceStyle: .dark,
            contentSize: .accessibilityExtraExtraExtraLarge,
            colorScheme: .dark,
            dynamicTypeSize: .accessibility5
        ),
    ]

    func testRepresentativeDashboardInBothThemesAndTextSizes() throws {
        // LoonextApp normally does this before its first frame. This test builds
        // the shipped view directly, so it owns the same setup explicitly.
        DesignFonts.register()

        var rendered: [String: RenderResult] = [:]
        for variant in variants {
            let result = try render(variant)
            rendered[variant.name] = result
            XCTAssertGreaterThan(
                result.pageCount,
                1,
                "\(variant.name) did not exercise the dashboard's scroll layout"
            )
        }

        // A filename saying “accessibility” is not evidence that the trait
        // reached the view. The full dashboard must become materially taller;
        // otherwise the large-text screenshots are duplicates wearing new names.
        let lightNormal = try XCTUnwrap(rendered["light-normal"])
        let lightAccessibility = try XCTUnwrap(rendered["light-accessibility"])
        let darkNormal = try XCTUnwrap(rendered["dark-normal"])
        let darkAccessibility = try XCTUnwrap(rendered["dark-accessibility"])
        XCTAssertGreaterThan(
            lightAccessibility.contentHeight,
            lightNormal.contentHeight * 1.15,
            "the light accessibility render did not grow with Dynamic Type"
        )
        XCTAssertGreaterThan(
            darkAccessibility.contentHeight,
            darkNormal.contentHeight * 1.15,
            "the dark accessibility render did not grow with Dynamic Type"
        )
    }

    func testACallThatIsGoingOn() async throws {
        for (name, call) in [
            ("in a call", PicturedCall.alone), ("in a call with one on hold", .withOneOnHold),
            ("in a call muted", .muted), ("in a call on hold", .onHold),
        ] {
            try await keepPictures(name, height: 844) { _ in inCallFixture(call) }
            // The bar above the tabs, when the screen is hidden.
            try await keepPictures("bar \(name)", height: 120) { _ in
                CallChip(manager: CallsManager.get(graph: AppGraph()), pictured: callsFixture(call)) {}
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(BrandColor.canvas)
            }
        }
        try await keepPictures("in a call in French", width: 360, height: 800, locale: MessageLocale.frCA) { _ in
            inCallFixture(.withOneOnHold)
        }
    }

    /// What whoever is on the line has booked (D366).
    func testACallAboutWorkThatIsOpen() async throws {
        for (name, work) in [
            ("in a call, more than one task", PicturedWork.more), ("in a call, late work", .late),
            ("in a call, nothing open", .nothing),
        ] {
            try await keepPictures(name, height: 844) { _ in inCallFixture(.alone, work: .fixture(work)) }
        }
        // The picture's own phone has 76 points more above and below than the smallest one (320 by 568).
        try await keepPictures(
            "in a call, small phone in French", width: 320, height: 644, locale: MessageLocale.frCA
        ) { _ in
            inCallFixture(.alone, work: .fixture(.more))
        }
        try await keepPictures("in a call on hold, small phone in French", width: 320, height: 644, locale: MessageLocale.frCA) { _ in
            inCallFixture(.onHold, work: .fixture(.more))
        }
        try await keepPictures("in a call, large text", height: 844) { _ in
            inCallFixture(.alone, work: .fixture(.more)).dynamicTypeSize(.accessibility3)
        }
    }

    private func fullDay() throws -> some View {
        let fixture = ForYouFixture()
        return fixture.page(try fixture.content(), askingForReferral: true)
    }

    func testTheRestOfForYou() async throws {
        let fixture = ForYouFixture()
        let day = try fixture.content()
        try await keepPictures("for you in French", width: 360, height: 800, locale: MessageLocale.frCA) { _ in
            fixture.page(day, locale: "fr-CA")
        }
        var picked = day
        picked.offers = [fixture.pickedTime(in: "c3")]
        try await keepPictures("for you with a picked time", height: 844) { _ in fixture.page(picked) }
        try await keepPictures(
            "for you with a picked time in French", width: 360, height: 800, locale: MessageLocale.frCA
        ) { _ in
            fixture.page(picked, locale: "fr-CA")
        }
        try await keepPictures("for you with panels kept open", height: 1900) { _ in
            fixture.page(day, layout: self.keptOpen("unassigned", "money_owed", "recent_calls", "response_time"))
        }
        try await keepPictures("for you with its reports open", height: 1900) { _ in
            fixture.page(day, layout: self.keptOpen("response_time", "satisfaction"))
        }
        try await keepPictures("for you with its lines pressed", height: 1900) { _ in
            fixture.page(day).environment(\.openPanelLines, true)
        }
        try await keepPictures("for you being arranged", height: 844) { _ in
            ArrangeSheet(page: fixture.arrangement(self.keptOpen("money_owed")), failed: false)
        }
        let untold = """
        {"not_told":[{"id":"s1","conversation_id":"c1","body":"Your visit has moved.","recipient":"Maria Alvarez",
          "phone_e164":"+14155560111"}],
         "waiting_on_you":[{"conversation_id":"c2","status":"open","last_message_at":"\(fixture.ago(90))",
          "contact":{"id":"p2","name":"Leo Martin","phone_e164":"+14155560155"}}]}
        """
        func off(_ customer: String, _ teammate: String) -> String {
            """
            {"covering":[{"conversation_id":"c1","status":"open","last_message_at":"\(fixture.ago(25))",
              "contact":{"id":"p1","name":"\(customer)","phone_e164":"+14155560156"},"assignee_name":"\(teammate)",
              "last_message":{"id":"m1","direction":"inbound","created_at":"\(fixture.ago(25))","has_attachments":false,
               "body":"Is somebody still coming today?"}}]}
            """
        }
        for (name, json, locale, width) in [
            ("with somebody not told", untold, "en", CGFloat(390)),
            ("with somebody not told in French", untold, MessageLocale.frCA, 320),
            ("with somebody off", off("Omar Haddad", "Sam Rivera"), "en", 390),
            (
                "with somebody off in French",
                off("Marie-Christine Thibodeau-Lafleur", "Alexandre Beauchemin"), MessageLocale.frCA, 360
            ),
        ] {
            let content = ForYouContent(forYou: try JSONDecoder().decode(ForYou.self, from: Data(json.utf8)))
            try await keepPictures("for you \(name)", width: width, height: 500, locale: locale) { _ in
                fixture.page(content, lines: false, locale: locale)
            }
        }
        let nothing = ForYouContent(forYou: try JSONDecoder().decode(ForYou.self, from: Data("{}".utf8)))
        try await keepPictures("for you with nothing to do", height: 844) { _ in
            fixture.page(nothing, lines: false)
        }
    }

    /// The usual page, less its last two, with these open where they stand.
    private func keptOpen(_ ids: String...) -> DashboardLayout {
        ids.reduce(DashboardLayout(panels: Array(DashboardLayouts.standard.panels.dropLast(2)))) { layout, id in
            DashboardLayouts.show(layout, id: id, size: DashboardLayouts.open)
        }
    }

    private func render(_ variant: Variant) throws -> RenderResult {
        let content = AnyView(try fullDay())
        let root = AnyView(
            content
                .appFont()
                // AppStrings reads this environment; Locale also fixes any
                // system formatting used by dates and numbers in the rows.
                .environment(\.appLocale, "en")
                .environment(\.locale, Locale(identifier: "en_CA"))
                // The UIKit trait below is the real OS channel. These explicit
                // SwiftUI values are also required because custom relative fonts
                // read DynamicTypeSize directly.
                .environment(\.colorScheme, variant.colorScheme)
                .environment(\.dynamicTypeSize, variant.dynamicTypeSize)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(BrandColor.canvas.ignoresSafeArea())
                .transaction { transaction in
                    transaction.disablesAnimations = true
                }
        )

        let host = UIHostingController(rootView: root)
        let container = UIViewController()
        let window = makeWindow()
        window.overrideUserInterfaceStyle = variant.interfaceStyle
        container.overrideUserInterfaceStyle = variant.interfaceStyle
        host.overrideUserInterfaceStyle = variant.interfaceStyle

        window.rootViewController = container
        container.addChild(host)
        host.view.frame = container.view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.view.addSubview(host.view)
        host.didMove(toParent: container)

        // `Font.custom(... relativeTo:)` follows SwiftUI's DynamicTypeSize;
        // `Font.scaled(...)` uses UIFontMetrics. Override both channels so the
        // accessibility render tests the whole design system rather than only
        // whichever font factory happened to be used on a given line.
        let traits = UITraitCollection(traitsFrom: [
            UITraitCollection(userInterfaceStyle: variant.interfaceStyle),
            UITraitCollection(preferredContentSizeCategory: variant.contentSize),
        ])
        container.setOverrideTraitCollection(traits, forChild: host)

        window.isHidden = false
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }

        settle(window)
        let scrollView = try XCTUnwrap(
            descendants(of: UIScrollView.self, in: host.view)
                .max(by: { $0.contentSize.height < $1.contentSize.height }),
            "ForYouPage no longer exposes a rendered ScrollView"
        )
        XCTAssertGreaterThan(scrollView.bounds.height, 0, "the dashboard viewport has no height")
        XCTAssertGreaterThan(
            scrollView.contentSize.height,
            scrollView.bounds.height,
            "the full fixture unexpectedly fits in one viewport"
        )

        let offsets = pageOffsets(for: scrollView)
        for (index, offset) in offsets.enumerated() {
            scrollView.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
            settle(window)

            let image = capture(host.view, scale: window.screen.scale)
            XCTAssertGreaterThan(image.size.width, 300, "\(variant.name) rendered no phone width")
            XCTAssertGreaterThan(image.size.height, 500, "\(variant.name) rendered no phone height")
            XCTAssertTrue(
                hasMoreThanOneColour(image),
                "\(variant.name) page \(index + 1) is one flat colour; nothing drew"
            )

            let page = String(format: "%02d", index + 1)
            let attachment = XCTAttachment(image: image)
            attachment.name = "dashboard-\(variant.name)-page-\(page).png"
            attachment.lifetime = .keepAlways
            add(attachment)
        }

        return RenderResult(
            contentHeight: scrollView.contentSize.height,
            pageCount: offsets.count
        )
    }

    /// Use the simulator's real viewport and safe-area geometry. Hosted unit
    /// tests normally have a UIWindowScene; the frame-only fallback keeps a
    /// missing scene loud in the image assertions instead of skipping green.
    private func makeWindow() -> UIWindow {
        if let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first {
            let window = UIWindow(windowScene: scene)
            window.frame = scene.screen.bounds
            return window
        }
        return UIWindow(frame: UIScreen.main.bounds)
    }

    private func settle(_ view: UIView) {
        view.setNeedsLayout()
        view.layoutIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        view.layoutIfNeeded()
    }

    private func descendants<T: UIView>(of type: T.Type, in root: UIView) -> [T] {
        var result = root.subviews.compactMap { $0 as? T }
        for child in root.subviews {
            result.append(contentsOf: descendants(of: type, in: child))
        }
        return result
    }

    /// Twenty-percent overlap prevents a row split exactly at a page boundary
    /// from disappearing between two otherwise-valid screenshots.
    private func pageOffsets(for scrollView: UIScrollView) -> [CGFloat] {
        let top = -scrollView.adjustedContentInset.top
        let bottom = max(
            top,
            scrollView.contentSize.height
                - scrollView.bounds.height
                + scrollView.adjustedContentInset.bottom
        )
        guard bottom > top + 1 else { return [top] }

        let step = max(1, scrollView.bounds.height * 0.8)
        var offsets = [top]
        var next = top + step
        while next < bottom - 1 {
            offsets.append(next)
            next += step
        }
        if let last = offsets.last, abs(last - bottom) > 1 {
            offsets.append(bottom)
        }
        return offsets
    }

    private func capture(_ view: UIView, scale: CGFloat) -> UIImage {
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = scale
        format.opaque = true
        return UIGraphicsImageRenderer(bounds: view.bounds, format: format).image { context in
            // drawHierarchy is closest to what the simulator presents. The
            // layer fallback keeps an offscreen host from producing a blank PNG
            // if UIKit declines that path before a key window exists.
            if !view.drawHierarchy(in: view.bounds, afterScreenUpdates: true) {
                view.layer.render(in: context.cgContext)
            }
        }
    }

    /// Sample into a known RGBA buffer. Merely receiving UIImage proves only
    /// that a background filled its bounds; two colours proves a mark, glyph,
    /// divider, or surface actually painted.
    private func hasMoreThanOneColour(_ image: UIImage) -> Bool {
        guard let source = image.cgImage else { return false }
        let side = 32
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        return pixels.withUnsafeMutableBytes { rawBuffer in
            guard let context = CGContext(
                data: rawBuffer.baseAddress,
                width: side,
                height: side,
                bitsPerComponent: 8,
                bytesPerRow: side * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                    | CGBitmapInfo.byteOrder32Big.rawValue
            ) else { return false }
            context.interpolationQuality = .low
            context.draw(source, in: CGRect(x: 0, y: 0, width: side, height: side))

            let bytes = rawBuffer.bindMemory(to: UInt8.self)
            guard bytes.count >= 8 else { return false }
            let first = (bytes[0], bytes[1], bytes[2], bytes[3])
            for index in stride(from: 4, to: bytes.count, by: 4) {
                if bytes[index] != first.0
                    || bytes[index + 1] != first.1
                    || bytes[index + 2] != first.2
                    || bytes[index + 3] != first.3 {
                    return true
                }
            }
            return false
        }
    }
}
