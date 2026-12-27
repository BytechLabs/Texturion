import XCTest

@testable import Loonext

/// Who the rows of an imported file are, and why some were left out.
final class ImportNamesTests: XCTestCase {
    private func result(_ rows: Int...) throws -> ImportResult {
        let errors = rows.map { #"{"row":\#($0),"reason":"no phone number"}"# }.joined(separator: ",")
        let json = #"{"imported":0,"updated":0,"skipped":\#(rows.count),"errors":[\#(errors)]}"#
        return try JSONDecoder().decode(ImportResult.self, from: Data(json.utf8))
    }

    func testARowIsFoundByTheNumberTheServerGivesIt() throws {
        // The server counts the header as 1 and a blank line like any other.
        let csv = "Mobile,Last,First\r\n+14165550100,Reyes,Dana\r\n\r\n,Nair,Priya\r\n12,,\r\n,,"
        var candidate = ContactImportCandidate(kind: .csv, fileName: "customers.csv", bytes: Data(csv.utf8))
        candidate.declaredColumns = [
            ContactImportColumnDeclaration(index: 0, action: .field(.phone), header: "Mobile"),
            ContactImportColumnDeclaration(index: 1, action: .field(.lastName), header: "Last"),
            ContactImportColumnDeclaration(index: 2, action: .field(.firstName), header: "First"),
        ]
        XCTAssertEqual(ImportNames.of(candidate, try result(4, 5, 6)), [4: "Priya Nair", 5: "12"])
    }

    func testACardGoesByItsOwnNameEvenWrittenInCodes() throws {
        let vcf = """
        BEGIN:VCARD
        FN:Reyes\\, Dana
        END:VCARD
        BEGIN:VCARD
        FN;ENCODING=QUOTED-PRINTABLE:Ren=C3=A9
        END:VCARD
        BEGIN:VCARD
        TEL:12
        END:VCARD
        """
        let candidate = ContactImportCandidate(kind: .vcard, fileName: "contacts.vcf", bytes: Data(vcf.utf8))
        XCTAssertEqual(ImportNames.of(candidate, try result(1, 2, 3)), [1: "Reyes, Dana", 2: "René"])
    }

    func testTheReasonsThisAppKnowsAreSaidInTheReadersWords() {
        XCTAssertEqual(ImportNames.reasonLine("no phone number", locale: nil), "No phone number")
        XCTAssertEqual(ImportNames.reasonLine("invalid phone: (empty)", locale: nil), "No phone number")
        XCTAssertEqual(
            ImportNames.reasonLine("invalid phone: 12", locale: nil), "12 isn't a US or Canada number"
        )
        XCTAssertEqual(
            ImportNames.reasonLine("duplicate phone in file: +14165550100", locale: MessageLocale.frCA),
            "Même numéro qu'un autre dans le fichier"
        )
        XCTAssertEqual(ImportNames.reasonLine("something new", locale: nil), "something new")
    }

    func testANumberIsReadOffTheEndOfAReason() {
        XCTAssertEqual(ImportNames.number(in: "already opted out: +14165550100"), "+14165550100")
        XCTAssertNil(ImportNames.number(in: "no phone number"))
        XCTAssertEqual(ContactImportKind.csv.rowName(12, locale: nil), "Row 12")
        XCTAssertEqual(ContactImportKind.vcard.rowName(12, locale: nil), "Card 12")
    }
}
