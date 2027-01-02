import XCTest
@testable import Loonext

/// A turned-down transfer is fixed in the form, at the field or file the shared catalogue names.
/// Nothing in the compiler connects that name to a TextField. The cases are the generated
/// vectors, so a catalogue entry added later is checked here too.
final class PortRejectionRoutingTests: XCTestCase {
    private struct RejectionVector: Decodable {
        let domain: String
        let reason: String
        let recognised: Bool
        let field: String?
    }

    /// Walk UP to the repo root from this source file. Copying the vectors into
    /// the test bundle would make them a second copy of the cases, which is the
    /// problem the vectors exist to solve.
    private func portVectors() throws -> [RejectionVector] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let candidate = dir
                .appendingPathComponent("packages/shared/vectors")
                .appendingPathComponent("rejections.json")
            if FileManager.default.fileExists(atPath: candidate.path) {
                let all = try JSONDecoder().decode(
                    [RejectionVector].self,
                    from: Data(contentsOf: candidate)
                )
                return all.filter { $0.domain == "port" }
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("rejections.json not found; run node scripts/generate-parity-vectors.mjs")
        return []
    }

    func testEverythingARefusalNamesIsInTheForm() throws {
        let cases = try portVectors()
        XCTAssertFalse(cases.isEmpty, "no port rejection vectors")
        for testCase in cases {
            guard let field = explainRejection(.port, testCase.reason)?.field else { continue }
            XCTAssertTrue(
                PortFixField.inputs.union(PortFixField.files).contains(field),
                "\(testCase.reason) routes to \(field), which the form in PortCards.swift doesn't have"
            )
        }
    }

    private func refused(_ reason: String, hasInvoice: Bool = true) throws -> PortRequest {
        let json = """
        {"id":"p1","phone_e164":"+14165550144","country":"CA","status":"exception","rejection_reason":"\(reason)",
         "has_loa":true,"has_invoice":\(hasInvoice),"has_account_number":true}
        """
        return try JSONDecoder().decode(PortRequest.self, from: Data(json.utf8))
    }

    func testTheFormOpensOnWhatWasRefusedOrIsMissing() throws {
        XCTAssertEqual(whatToFix(try refused("ACCOUNT_NUMBER_MISMATCH")), [PortFixField.accountNumber])
        XCTAssertEqual(whatToFix(try refused("LOA_MISMATCH", hasInvoice: false)), PortFixField.files)
        // The whole address was turned down, whichever line of it is wrong.
        XCTAssertEqual(
            whatToFix(try refused("SERVICE_ADDRESS_MISMATCH")),
            [
                PortFixField.serviceStreet, PortFixField.serviceLocality, PortFixField.serviceAdminArea,
                PortFixField.servicePostalCode,
            ]
        )
        XCTAssertNil(whatToFix(try refused("Call us about this line")))
    }

    func testACanadianMobileNumberNeedsNoPin() {
        XCTAssertTrue(needsTransferPin("US", isWireless: true))
        XCTAssertFalse(needsTransferPin("CA", isWireless: true))
        XCTAssertFalse(needsTransferPin("US", isWireless: false))
        XCTAssertTrue(carrierAsksByText("CA", isWireless: true))
        XCTAssertFalse(carrierAsksByText("CA", isWireless: false))
    }

    /// A field somebody is sent to has to be one the resubmit sends.
    func testEveryRoutedFieldIsSentByTheResubmitBody() {
        let body = PortForm(accountNumber: "88213", pinPasscode: "4410").fieldsJson(asksForPin: true)
        for field in PortFixField.inputs {
            XCTAssertNotNil(body[field], "\(field) is routed to but never sent")
        }
    }

    func testAnAccountNumberAndPinLeftBlankStayAsTheyAre() {
        let form = PortForm(
            entityName: "Northside Painting Ltd", authPersonName: "Dana Chen", street: "12 King St W",
            locality: "Toronto", adminArea: "ON", postalCode: "M5H 1A1"
        )
        XCTAssertFalse(form.isComplete(needsPin: true, onFile: [PortFixField.accountNumber]))
        XCTAssertTrue(
            form.isComplete(needsPin: true, onFile: [PortFixField.accountNumber, PortFixField.pinPasscode])
        )
        let sent = form.fieldsJson(asksForPin: true)
        XCTAssertNil(sent[PortFixField.accountNumber])
        XCTAssertNil(sent[PortFixField.pinPasscode])
    }

    /// The notice says its plain line only when nothing was explained, so nil
    /// has to keep being the answer for a reason nobody has taught it.
    func testAnUnreadableReasonStaysUntranslated() {
        XCTAssertNil(explainRejection(.port, nil))
        XCTAssertNil(explainRejection(.port, "   "))
        XCTAssertNil(explainRejection(.port, "### ###"))
    }

    func testTheCarriersOwnWordsReachTheCustomerAndItsCodesDoNot() {
        XCTAssertEqual(readRejection(.port, "ERR_9471_VENDOR_SPECIFIC"), RejectionReading(known: [], said: nil))
        XCTAssertEqual(readRejection(.port, "Call us about this line").said, "Call us about this line")
    }
}

/// The advice that keeps a business from losing its number shows for the same statuses everywhere.
final class PortDatedParityTests: XCTestCase {
    private func repoPath(_ relative: String) throws -> URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while true {
            let candidate = dir.appendingPathComponent(relative)
            if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
            let parent = dir.deletingLastPathComponent()
            if parent.path == dir.path { break }
            dir = parent
        }
        XCTFail("packages/shared is not reachable from \(#filePath)")
        throw CocoaError(.fileNoSuchFile)
    }

    private func sharedPorting() throws -> String {
        try String(contentsOf: try repoPath("packages/shared/src/porting.ts"), encoding: .utf8)
    }

    func testTheStatusesThatHaveADateMatchTheSharedModule() throws {
        let source = try sharedPorting()
        // AFTER the opening bracket: the declaration is `: readonly string[] = [`,
        // so cutting at the first `]` stops inside the TYPE and reads nothing.
        guard let listStart = source.range(of: "PORT_DATED_STATUSES"),
            let open = source.range(of: "= [", range: listStart.upperBound ..< source.endIndex),
            let close = source.range(of: "]", range: open.upperBound ..< source.endIndex)
        else {
            return XCTFail("PORT_DATED_STATUSES is no longer a list in the shared module")
        }
        let body = source[open.upperBound ..< close.lowerBound]
        let shared = Set(
            body
                .split(separator: ",")
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
                .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "\"")) }
        )
        XCTAssertEqual(shared, portDatedStatuses)
    }
}
