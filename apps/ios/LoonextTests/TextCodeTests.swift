import CoreImage
import SwiftUI
import UIKit
import XCTest

@testable import Loonext

/// D367: the QR code people scan to text a number. Read back here, because the system draws it.
@MainActor
final class TextCodeTests: XCTestCase {
    func testThePictureStartsATextInBothLanguages() throws {
        for words in ["Scan to text us", "Balayez pour nous texter"] {
            let picture = try XCTUnwrap(drawTextCode(e164: "+14155550100", words: words, label: "(415) 555-0100"))
            let reader = try XCTUnwrap(CIDetector(ofType: CIDetectorTypeQRCode, context: nil))
            let found = reader.features(in: try XCTUnwrap(CIImage(image: picture)))
            XCTAssertEqual(found.compactMap { ($0 as? CIQRCodeFeature)?.messageString }, ["sms:+14155550100"])
            XCTAssertEqual(picture.size, CGSize(width: 1188, height: 1488))
        }
    }

    func testTheSheetInBothThemes() async throws {
        try await keepPictures("text code", height: 760) { _ in
            SettingSheet(
                title: AppStrings.translate("en", "settings.textCodeTitle"),
                message: AppStrings.translate("en", "settings.textCodeHint")
            ) {
                TextCodePicture(e164: "+14155550100", words: "Scan to text us")
            }
        }
    }
}
