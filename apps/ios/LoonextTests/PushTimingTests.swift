import SwiftUI
import XCTest

@testable import Loonext

/// One choice covers all nine kinds of notification (web: `push-timing-rows.test.tsx`).
final class PushTimingTests: XCTestCase {
    private let everythingAtOnce = NotificationPrefs(email_enabled: true, push_enabled: true)

    private var kinds: [String] { OnCall.localisedCategoryLabels().map(\.key) }

    func testGroupingEverythingFillsInTheWindow() {
        let grouped = everythingAtOnce.withModes { _ in OnCall.deliveryBatched }
        XCTAssertEqual(
            grouped.delivery,
            Dictionary(uniqueKeysWithValues: kinds.map { ($0, OnCall.deliveryBatched) })
        )
        XCTAssertEqual(grouped.batch_window_minutes, 15)
        XCTAssertNil(grouped.summary_at)
    }

    func testOnceADayFillsInATime() {
        let daily = everythingAtOnce.withModes { _ in OnCall.deliverySummary }
        XCTAssertEqual(daily.summary_at, "17:00")
        XCTAssertNil(daily.batch_window_minutes)
    }

    func testStraightAwayClearsEveryKindAndKeepsTheDailySummary() {
        var prefs = everythingAtOnce
        prefs.delivery = ["voicemails": OnCall.deliverySummary]
        prefs.summary_at = "18:30"
        let atOnce = prefs.withModes { _ in OnCall.deliveryImmediate }
        XCTAssertEqual(atOnce.delivery, [:])
        XCTAssertEqual(atOnce.summary_at, "18:30")
    }

    func testTheRowSaysOneChoiceOnlyWhenItCoversEveryKind() {
        XCTAssertEqual(everythingAtOnce.sharedMode, OnCall.deliveryImmediate)
        XCTAssertEqual(
            everythingAtOnce.withModes { _ in OnCall.deliveryBatched }.sharedMode, OnCall.deliveryBatched
        )
        var prefs = everythingAtOnce
        prefs.delivery = ["voicemails": OnCall.deliverySummary]
        XCTAssertNil(prefs.sharedMode)
    }

    func testChangingOneKindLeavesTheOthers() {
        var prefs = everythingAtOnce
        prefs.delivery = ["voicemails": OnCall.deliverySummary]
        let next = prefs.withModes { $0 == "missed_calls" ? OnCall.deliveryBatched : prefs.mode(of: $0) }
        XCTAssertEqual(
            next.delivery,
            ["voicemails": OnCall.deliverySummary, "missed_calls": OnCall.deliveryBatched]
        )
    }

    func testChoosingWhenTheyArriveTurnsPushBackOn() {
        var off = everythingAtOnce
        off.push_enabled = false
        XCTAssertTrue(off.withModes { _ in OnCall.deliveryBatched }.push_enabled)
    }

    func testTheSwitchBringsPushBackFromNeverOnThisPhoneInOnePress() {
        XCTAssertTrue(PhonePushState.off.missing(pushEnabled: false) == (push: true, thisPhone: true))
        XCTAssertTrue(PhonePushState.on.missing(pushEnabled: false) == (push: true, thisPhone: false))
        XCTAssertTrue(PhonePushState.off.missing(pushEnabled: true) == (push: false, thisPhone: true))
    }

    func testTheChoicesThatWaitSayThatEmergenciesDont() {
        for (locale, word) in [("en", "mergencies"), ("fr-CA", "urgences")] {
            for (choice, isTrue) in [("Immediate", false), ("Batched", true), ("Summary", true)] {
                let detail = AppStrings.translate(locale, "domain.delivery\(choice)Detail")
                XCTAssertEqual(detail.contains(word), isTrue, detail)
            }
        }
    }

    @MainActor
    func testTheRowsAndWhatTheyOpenInBothThemes() async throws {
        let prefs = everythingAtOnce
        try await keepPictures("push timing", height: 420, answers: [:], until: nil) { _ in
            VStack {
                SettingsCard(title: "How we reach you") {
                    VStack(alignment: .leading, spacing: 8) {
                        PushTimingRows(prefs: prefs, onSave: { _ in }, onNever: {})
                    }
                }
                Spacer()
            }
            .background(BrandColor.canvas)
        }
        try await keepPictures("push timing choices", height: 700, answers: [:], until: nil) { _ in
            DeliveryChoicesSheet(prefs: prefs, onSave: { _ in }, onNever: {})
        }
        var differing = prefs
        differing.delivery = ["voicemails": OnCall.deliverySummary]
        try await keepPictures("push timing each kind", height: 1000, answers: [:], until: nil) { _ in
            DeliveryChoicesSheet(prefs: differing, onSave: { _ in }, onNever: {})
        }
    }
}
