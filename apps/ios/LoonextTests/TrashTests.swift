import XCTest

@testable import Loonext

/// #735: the Trash list decodes the way `GET /v1/trash` sends it, and a row says
/// what it is, who deleted it and how long is left in the same words as the web.
final class TrashTests: XCTestCase {
    private let json = """
    {
      "data": [
        {
          "kind": "conversation",
          "id": "11111111-1111-1111-1111-111111111111",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": "u-me",
          "purge_after": "2026-12-09T15:00:00Z",
          "conversation": { "contact_name": "Dana Whitcomb", "contact_phone": "+14165550134", "message_count": 12 }
        },
        {
          "kind": "message",
          "id": "22222222-2222-2222-2222-222222222222",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": null,
          "purge_after": "2026-12-09T15:00:00Z",
          "message": {
            "contact_name": null,
            "contact_phone": "+14155550188",
            "conversation_id": "c2",
            "direction": "note",
            "snippet": null
          }
        },
        {
          "kind": "call",
          "id": "33333333-3333-3333-3333-333333333333",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": "u-other",
          "purge_after": "2026-12-09T15:00:00Z",
          "call": {
            "contact_name": "Marta Reyes",
            "contact_phone": null,
            "outcome": "missed",
            "started_at": "2026-11-08T12:00:00Z",
            "has_voicemail": true
          }
        },
        {
          "kind": "voicemail",
          "id": "33333333-3333-3333-3333-333333333333",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": null,
          "purge_after": "2026-12-09T15:00:00Z",
          "voicemail": {
            "contact_name": null,
            "contact_phone": null,
            "started_at": "2026-11-08T12:00:00Z",
            "voicemail_seconds": 42
          }
        },
        {
          "kind": "file",
          "id": "55555555-5555-5555-5555-555555555555",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": null,
          "purge_after": "2026-12-09T15:00:00Z",
          "file": {
            "contact_name": "Dana Whitcomb",
            "contact_phone": null,
            "file_name": "quote.pdf",
            "content_type": "application/pdf"
          }
        },
        {
          "kind": "task",
          "id": "44444444-4444-4444-4444-444444444444",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": null,
          "purge_after": "2026-12-09T15:00:00Z",
          "task": {
            "contact_name": "Marta Reyes",
            "contact_phone": null,
            "number": 12,
            "title": "Replace the tap",
            "later": 2
          }
        },
        {
          "kind": "estimate",
          "id": "66666666-6666-6666-6666-666666666666",
          "deleted_at": "2026-11-09T15:00:00Z",
          "deleted_by_user_id": null,
          "purge_after": "2026-12-09T15:00:00Z"
        }
      ],
      "next_cursor": "abc"
    }
    """

    private func decode() throws -> Page<TrashRow> {
        try JSONDecoder().decode(Page<TrashRow>.self, from: Data(json.utf8))
    }

    func testTheListDecodesEveryKindAndTheCursor() throws {
        let page = try decode()
        XCTAssertEqual(page.data.count, 7)
        XCTAssertEqual(page.next_cursor, "abc")
        XCTAssertEqual(page.data[0].kind, "conversation")
        XCTAssertEqual(page.data[0].details?.message_count, 12)
        XCTAssertEqual(page.data[1].details?.direction, "note")
        XCTAssertNil(page.data[1].deleted_by_user_id)
        XCTAssertNil(page.data[1].details?.contact_name)
        XCTAssertEqual(page.data[2].details?.has_voicemail, true)
        XCTAssertEqual(page.data[3].details?.voicemail_seconds, 42)
    }

    func testACallAndItsVoicemailShareAnIdButNotAKey() throws {
        let page = try decode()
        XCTAssertEqual(page.data[2].id, page.data[3].id)
        XCTAssertNotEqual(page.data[2].rowKey, page.data[3].rowKey)
    }

    func testAKindThisBuildCannotRestoreIsHidden() throws {
        let page = try decode()
        let kept = TrashText.usable(page.data)
        XCTAssertEqual(kept.count, 6)
        XCTAssertFalse(kept.contains { $0.kind == "estimate" })
    }

    func testDaysLeftRoundsUpAndNeverSaysOneDayForAnHour() {
        let now = ISO8601DateFormatter().date(from: "2026-11-10T00:00:00Z")!
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "2026-11-10T01:00:00Z", now: now), 0)
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "2026-11-11T00:00:00Z", now: now), 1)
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "2026-11-11T06:00:00Z", now: now), 2)
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "2026-12-10T00:00:00Z", now: now), 30)
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "2026-11-01T00:00:00Z", now: now), 0)
        XCTAssertEqual(TrashText.daysLeft(purgeAfter: "not a date", now: now), 0)
    }

    func testDaysLeftSpeaksInBothLanguages() {
        let now = ISO8601DateFormatter().date(from: "2026-11-10T00:00:00Z")!
        XCTAssertEqual(
            TrashText.daysLeftLabel(purgeAfter: "2026-11-11T00:00:00Z", locale: MessageLocale.en, now: now),
            "1 day left"
        )
        XCTAssertEqual(
            TrashText.daysLeftLabel(purgeAfter: "2026-11-20T00:00:00Z", locale: MessageLocale.frCA, now: now),
            "10 jours restants"
        )
        XCTAssertEqual(
            TrashText.daysLeftLabel(purgeAfter: "2026-11-10T02:00:00Z", locale: MessageLocale.en, now: now),
            "Erased within a day"
        )
    }

    func testARowNamesTheCustomerThenWhatIsInside() throws {
        let rows = try decode().data
        let en = MessageLocale.en
        XCTAssertEqual(TrashText.whoLabel(rows[0], locale: en), "Dana Whitcomb")
        XCTAssertEqual(TrashText.detailLabel(rows[0], locale: en), "12 messages")
        // No name: the number; a note with no text says so.
        XCTAssertEqual(TrashText.kindLabel(rows[1], locale: en), "Note")
        XCTAssertEqual(TrashText.whoLabel(rows[1], locale: en), "(415) 555-0188")
        XCTAssertEqual(TrashText.detailLabel(rows[1], locale: en), "No text")
        let text = TrashRow(
            id: "t", kind: "message", deleted_at: "", purge_after: "", message: TrashDetails(snippet: " Thursday ")
        )
        XCTAssertEqual(TrashText.words(text), "Thursday")
        XCTAssertEqual(TrashText.detailLabel(text, locale: en), "“Thursday”")
        XCTAssertEqual(TrashText.detailLabel(rows[2], locale: en), "Missed. Includes a voicemail")
        // No name and no number.
        XCTAssertEqual(TrashText.whoLabel(rows[3], locale: en), "Unknown contact")
        XCTAssertEqual(TrashText.detailLabel(rows[3], locale: en), "Voicemail, 42 sec")
        // A file is whose it is, then its name.
        XCTAssertEqual(TrashText.whoLabel(rows[4], locale: en), "Dana Whitcomb")
        XCTAssertEqual(TrashText.kindLabel(rows[4], locale: en), "File")
        XCTAssertEqual(TrashText.detailLabel(rows[4], locale: en), "quote.pdf")
    }

    private func file(name: String? = nil, contact: String? = nil, type: String = "image/jpeg") -> TrashRow {
        TrashRow(
            id: "f1",
            kind: "file",
            deleted_at: "2026-11-09T15:00:00Z",
            purge_after: "2026-12-09T15:00:00Z",
            file: TrashDetails(contact_name: contact, file_name: name, content_type: type)
        )
    }

    func testAPhotoIsNamedByItsCustomerAndNeverByItsFileName() {
        let en = MessageLocale.en
        let photo = file(name: "IMG_4021.jpg", contact: "Dana Whitcomb")
        XCTAssertEqual(TrashText.kindLabel(photo, locale: en), "Photo")
        XCTAssertEqual(TrashText.whoLabel(photo, locale: en), "Dana Whitcomb")
        XCTAssertEqual(TrashText.detailLabel(photo, locale: en), "Photo")
        XCTAssertEqual(TrashText.symbol(photo), "photo")
        // Nobody to name it by.
        let alone = file(name: "IMG_4021.jpg")
        XCTAssertEqual(TrashText.whoLabel(alone, locale: en), "IMG_4021.jpg")
        XCTAssertEqual(TrashText.detailLabel(alone, locale: en), "Photo")
        XCTAssertEqual(TrashText.whoLabel(file(), locale: en), "Photo")
        XCTAssertEqual(TrashText.detailLabel(file(), locale: en), "")
        XCTAssertEqual(TrashText.detailLabel(file(contact: "Dana Whitcomb", type: "application/pdf"), locale: en), "File")
    }

    func testATaskGoesByItsTitleAndByItsNumberWithoutOne() throws {
        let en = MessageLocale.en
        let task = TrashLinkedTask(id: "k1", number: 7, trashed: true, title: "Replace the tap")
        XCTAssertEqual(TrashText.taskLabel(task, locale: en), "Includes the task \u{201C}Replace the tap\u{201D}")
        let old = try JSONDecoder().decode(
            TrashLinkedTask.self, from: Data(#"{"id":"k1","number":7,"trashed":false}"#.utf8)
        )
        XCTAssertEqual(TrashText.taskLabel(old, locale: en), "Linked task #7")
    }

    func testADeletedTaskIsItselfWithItsCustomerAndTheLaterOnesUnderIt() throws {
        let en = MessageLocale.en
        var row = try decode().data[5]
        XCTAssertEqual(TrashText.kindLabel(row, locale: en), "Task")
        XCTAssertEqual(TrashText.whoLabel(row, locale: en), "Replace the tap")
        XCTAssertEqual(TrashText.detailLabel(row, locale: en), "Marta Reyes")
        XCTAssertEqual(TrashText.laterLine(row, locale: en), "Includes the 2 after it")
        row.task?.later = 1
        XCTAssertEqual(TrashText.laterLine(row, locale: en), "Includes the one after it")
        row.task = TrashDetails(title: "Replace the tap", later: 0)
        XCTAssertEqual(TrashText.detailLabel(row, locale: en), "")
        XCTAssertNil(TrashText.laterLine(row, locale: en))
    }

    func testTwoDeletedTasksOfOneNameAreToldApartByTheirTime() throws {
        let zone = try XCTUnwrap(TimeZone(identifier: "America/New_York"))
        let clock = TaskClock(now: try XCTUnwrap(parseWireTimestamp("2026-12-22T15:00:00Z")), in: zone)
        var row = try decode().data[5]
        func line(_ task: TrashDetails) -> String? {
            row.task = task
            let said = TrashText.timeLine(row, clock: clock, locale: MessageLocale.en)
            return said?.replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
                .replacingOccurrences(of: " EST", with: "")
        }
        XCTAssertEqual(line(TrashDetails(scheduled_at: "2026-12-26T15:00:00Z")), "Booked Sat 10 AM")
        XCTAssertEqual(line(TrashDetails(scheduled_at: "2026-12-19T15:00:00Z")), "Was booked Dec 19, 10 AM")
        XCTAssertEqual(line(TrashDetails(due_on: "2026-12-23")), "Due tomorrow")
        XCTAssertEqual(line(TrashDetails(due_on: "2026-12-19")), "Was due Dec 19")
        XCTAssertNil(line(TrashDetails(title: "Replace the tap")))
    }

    func testDeleteForeverSaysOnlyWhatIsTrueOfWhatIsErased() throws {
        let rows = try decode().data
        let en = MessageLocale.en
        XCTAssertEqual(
            rows.prefix(6).map { TrashText.purgeLabel($0, locale: en) },
            [
                "This conversation with Dana Whitcomb can't be brought back.",
                "This note about (415) 555-0188 can't be brought back.",
                "This call with Marta Reyes can't be brought back.",
                "This can't be brought back.",
                "The file \u{201C}quote.pdf\u{201D} can't be brought back.",
                "The task \u{201C}Replace the tap\u{201D} can't be brought back.",
            ]
        )
        let photo = file(name: "IMG_4021.jpg", contact: "Dana Whitcomb")
        XCTAssertEqual(TrashText.purgeLabel(photo, locale: en), "This photo can't be brought back.")
    }

    func testWhoDeletedItIsYouAColleagueOrNobodyKnown() throws {
        let rows = try decode().data
        func line(_ row: TrashRow, names: [String: String] = ["u-other": "Ari Bell"]) -> String {
            TrashText.deletedLine(
                row, when: "3:42 PM", locale: MessageLocale.en, meUserId: "u-me", memberNames: names
            )
        }
        XCTAssertEqual(line(rows[0]), "Deleted 3:42 PM by you")
        XCTAssertEqual(line(rows[2]), "Deleted 3:42 PM by Ari Bell")
        XCTAssertEqual(line(rows[2], names: [:]), "Deleted 3:42 PM by someone")
        XCTAssertEqual(line(rows[1]), "Deleted 3:42 PM")
    }

    func testALabelIsANumberToCopyOnlyWhenItIsTheCustomersNumber() throws {
        let rows = try decode().data
        XCTAssertEqual(TrashText.number(in: "(415) 555-0188", of: rows[1]), "+14155550188")
        XCTAssertNil(TrashText.number(in: "No text", of: rows[1]))
        XCTAssertNil(TrashText.number(in: "Dana Whitcomb", of: rows[0]))
        XCTAssertNil(TrashText.number(in: "Marta Reyes", of: rows[2]))
    }

    func testEachKindHasItsOwnSymbol() throws {
        let rows = try TrashText.usable(decode().data)
        XCTAssertEqual(Set(rows.map(TrashText.symbol)).count, rows.count)
    }
}
