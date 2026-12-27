import XCTest

@testable import Loonext

/// The files people really have, from `packages/shared/vectors/contact-files.json`: Excel's
/// semicolons and Windows letters, and an Android phone's vCard. The server and the website run the
/// same cases, because the server refuses columns or properties it doesn't see itself.
final class ContactFileTests: XCTestCase {
    private struct Cases: Decodable {
        struct Csv: Decodable {
            let name: String
            let file: Data
            let delimiter: String
            let rows: [[String]]
        }

        struct Card: Decodable {
            let name: String
            let file: Data
            let shown: [String]
            let properties: [String]
        }

        struct Heading: Decodable {
            let name: String
            let headings: [String]
            let address: String?
        }

        let csv: [Csv]
        let cards: [Card]
        let headings: [Heading]
    }

    private func cases() throws -> Cases {
        var folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while folder.path != "/" {
            let file = folder.appendingPathComponent("packages/shared/vectors/contact-files.json")
            if FileManager.default.fileExists(atPath: file.path) {
                return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: file))
            }
            folder = folder.deletingLastPathComponent()
        }
        throw XCTSkip("contact-files.json is not in this checkout")
    }

    func testASpreadsheetIsReadIntoTheSameRowsAsOnTheServer() throws {
        for sheet in try cases().csv {
            let text = ContactFile.text(sheet.file)
            XCTAssertEqual(String(ContactFile.delimiter(text)), sheet.delimiter, sheet.name)
            let read = ContactColumns.parse(text)
            XCTAssertEqual([read.headers] + read.rows, sheet.rows, sheet.name)
        }
    }

    func testAVCardAsksAboutTheSamePropertiesAsTheServer() throws {
        for file in try cases().cards {
            let asked = VCardProperties.scan(ContactFile.text(file.file)).map(\.name)
            XCTAssertEqual(asked.sorted(), file.properties, file.name)
        }
    }

    func testACardGoesByTheNameWrittenOnIt() throws {
        for file in try cases().cards {
            let errors = file.shown.indices.map { #"{"row":\#($0 + 1),"reason":"no phone number"}"# }
            let json = #"{"imported":0,"updated":0,"skipped":0,"errors":[\#(errors.joined(separator: ","))]}"#
            let result = try JSONDecoder().decode(ImportResult.self, from: Data(json.utf8))
            let candidate = ContactImportCandidate(kind: .vcard, fileName: "contacts.vcf", bytes: file.file)
            let names = ImportNames.of(candidate, result)
            XCTAssertEqual(file.shown.indices.map { names[$0 + 1] ?? "" }, file.shown, file.name)
        }
    }

    func testTheAddressColumnIsTheAddress() throws {
        for file in try cases().headings {
            let found = ContactColumns.detect(file.headings)[.address].map { file.headings[$0] }
            XCTAssertEqual(found, file.address, file.name)
        }
    }

    func testEveryWindowsLetterIsRead() {
        XCTAssertEqual(ContactFile.text(Data([0x80, 0x85, 0x99, 0x9F, 0xA0, 0xFF])), "€…™Ÿ\u{A0}ÿ")
    }
}
