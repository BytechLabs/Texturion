import SwiftUI
import XCTest

@testable import Loonext

/// Pictures of Settings > Team and Settings > Devices, for the people who can manage a team
/// and for the people who cannot.
@MainActor
final class TeamSectionTests: XCTestCase {
    private func ago(_ hours: Double) -> String {
        ISO8601DateFormatter().string(from: Date().addingTimeInterval(-hours * 3600))
    }

    private func page(_ rows: [String]) -> String {
        "{\"data\":[\(rows.joined(separator: ","))],\"next_cursor\":null}"
    }

    private func person(_ id: String, _ name: String, _ role: String, removedAt: String? = nil) -> String {
        let removed = removedAt.map { "\"\($0)\"" } ?? "null"
        return """
        {"id":"m\(id)","user_id":"u\(id)","role":"\(role)","display_name":"\(name)",\
        "created_at":"\(ago(2000))","deactivated_at":\(removed)}
        """
    }

    private func invite(
        _ id: String, _ email: String, _ role: String, expires: String, note: String? = nil, kind: String = "email"
    ) -> String {
        let said = note.map { "\"\($0)\"" } ?? "null"
        let name = kind == "link" ? "\"Jake\"" : "null"
        return """
        {"id":"\(id)","company_id":"c1","invited_by":"u1","email":"\(email)","name":\(name),"role":"\(role)",\
        "expires_at":"\(expires)","created_at":"\(ago(100))","note":\(said),\
        "allowed_actions":["revoke","resend"],"kind":"\(kind)"}
        """
    }

    private func device(
        _ id: String, _ client: String, _ agent: String, _ place: String?, _ hours: Double, current: Bool = false
    ) -> String {
        let location = place.map { "\"\($0)\"" } ?? "null"
        return """
        {"id":"\(id)","client":"\(client)","user_agent":"\(agent)","location":\(location),\
        "signed_in_at":"\(ago(hours + 200))","last_active_at":"\(ago(hours))","current":\(current)}
        """
    }

    private func teamDevice(_ id: String, _ member: String, _ hours: Double) -> String {
        """
        {"id":"\(id)","member_id":"\(member)","client":"ios","signed_in_at":"\(ago(hours + 100))",\
        "last_active_at":"\(ago(hours))"}
        """
    }

    private var answers: [String: String] {
        let windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"
        let home = "Toronto, Ontario, CA"
        return [
            "GET /v1/members": page([
                person("1", "Dana Brightside", "owner"),
                person("2", "Sam Rivera", "admin"),
                person("3", "Jo Painter", "member"),
                person("4", "Lee Sparks", "member"),
                person("5", "Alex Munro", "member", removedAt: ago(400)),
            ]),
            "GET /v1/invites": page([
                invite(
                    "i1", "casey@example.com", "member", expires: ago(-120),
                    note: "You'll be on the Birch Lane job with Sam."
                ),
                invite("i3", "", "member", expires: ago(-160), kind: "link"),
                invite("i2", "books@example.com", "bookkeeper", expires: ago(30)),
            ]),
            "GET /v1/numbers/access/newcomer": numbers([("n1", "Main office", "text"), ("n2", "Emergency", "text")]),
            "GET /v1/company/ownership": #"{"owner_member_id":"m1","i_am_owner":true,"can_offer":true}"#,
            "GET /v1/sessions": page(
                [device("s1", "ios", "Loonext/1", home, 0, current: true)]
                    + (2 ... 9).map { device("s\($0)", "web", windows, home, Double($0) * 30) }
            ),
            "GET /v1/members/sessions": page([
                teamDevice("t1", "m1", 0), teamDevice("t2", "m2", 2), teamDevice("t3", "m2", 20),
                teamDevice("t4", "m3", 5),
            ]),
        ]
    }

    private func scope(_ server: AnsweringServer, role: String) -> SettingsScope {
        let store = signedInStore()
        let graph = AppGraph(sessionStore: store, transport: server)
        return SettingsScope(
            graph: graph,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            companyId: "c1",
            me: Me(user_id: "u1", display_name: "Dana Brightside", memberships: [], email_state: nil, company: nil),
            role: role,
            showMessage: { _ in }
        )
    }

    private func company() throws -> CompanyView {
        let json = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,"plan":"pro",
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}
        """
        return try JSONDecoder().decode(CompanyView.self, from: Data(json.utf8))
    }

    func testALinkInviteAsksForNoEmailAndANewOneBringsItsLink() async throws {
        let link = "https://app.example.test/invite/" + String(repeating: "A", count: 43)
        let made = String(invite("i3", "", "member", expires: ago(-160), kind: "link").dropLast())
            + ",\"email_sent\":false,\"link\":\"\(link)\"}"
        let server = AnsweringServer(["POST /v1/invites": made, "POST /v1/invites/i3/resend": made])
        let repo = scope(server, role: MemberRole.owner).repo

        let invite = try await repo.createInvite("c1", email: nil, name: "Jake", role: MemberRole.member)
        XCTAssertTrue(invite.isLink)
        XCTAssertEqual(invite.link, link)
        let resent = try await repo.resendInvite("c1", inviteId: "i3")
        XCTAssertEqual(resent.link, link)
    }

    private func numbers(_ levels: [(id: String, label: String, level: String)]) -> String {
        let rows = levels.enumerated().map { index, number in
            """
            {"phone_number_id":"\(number.id)","number_e164":"+1415556010\(index)","label":"\(number.label)",\
            "level":"\(number.level)","decided_by":"unruled","principal":null}
            """
        }
        return "{\"user_id\":\"u3\",\"numbers\":[\(rows.joined(separator: ","))]}"
    }

    func testOnePersonsNumbersAndAnInvitesAreSaved() async throws {
        let server = AnsweringServer([
            "GET /v1/numbers/access/newcomer": numbers([("n1", "Main office", "text"), ("n2", "Emergency", "text")]),
            "PUT /v1/numbers/n1/access/people/u3": #"{"phone_number_id":"n1","user_id":"u3","level":"none"}"#,
            "PATCH /v1/invites/i1": invite("i1", "casey@example.com", "member", expires: ago(-120)),
        ])
        let repo = scope(server, role: MemberRole.owner).repo

        let rows = try await repo.newcomerNumbers("c1", role: MemberRole.member).with(["n2": "none"])
        XCTAssertEqual(rows.map(\.level), ["text", "none"])
        XCTAssertEqual(rows.first?.label, "Main office")
        try await repo.setMemberNumber("c1", userId: "u3", numberId: "n1", level: "none")
        try await repo.changeInviteNumbers("c1", inviteId: "i1", numbers: ["n2": "none"])
    }

    private func decoded<Value: Decodable>(_ json: String) throws -> Value {
        try JSONDecoder().decode(Value.self, from: Data(json.utf8))
    }

    func testAPersonInBothThemes() async throws {
        let member: Member = try decoded(person("3", "Jo Painter", "member"))
        let path = "GET /v1/numbers/access/explain/u3"
        let answer = numbers([("n1", "Main office", "text"), ("n2", "Emergency", "none")])
        let answers = [path: answer, "GET /v1/members/m3/holdings": #"{"conversations":0,"tasks":0}"#]
        try await keepPictures("team person", height: 620, answers: answers, until: path) { server in
            PersonSheet(
                scope: scope(server, role: MemberRole.owner), member: member, name: "Jo Painter", teammates: [],
                onChanged: {}
            )
        }
    }

    func testWhoTakesOverInBothThemes() async throws {
        let sam: Member = try decoded(person("3", "Sam Rivera", "member"))
        let others: [Member] = [
            try decoded(person("1", "Dana Sample", "owner")), try decoded(person("4", "Kit Ledger", "bookkeeper")),
        ]
        XCTAssertEqual(others.workers().map(\.display_name), ["Dana Sample"])
        XCTAssertEqual(others.workers(onIt: ["u4"]).count, 2)
        let change = RoleChange(member: sam, name: "Sam Rivera", isSelf: false, role: MemberRole.readOnly)
        XCTAssertTrue(change.stopsAnswering)
        XCTAssertFalse(change.givesUp)
        let holdings: MemberHoldings = try decoded(#"{"conversations":2,"tasks":1}"#)
        try await keepPictures("team new role", height: 420, answers: [:], until: nil) { _ in
            RoleChangeSheet(
                change: change, holdings: holdings, loading: false, teammates: others, meUserId: "u1",
                pending: false, error: nil, takesOver: .constant("u1"), onConfirm: {}, onDismiss: {}
            )
        }
    }

    func testInvitingInBothThemes() async throws {
        let path = "GET /v1/numbers/access/newcomer"
        for (name, prefersEmail) in [("team invite link", false), ("team invite email", true)] {
            try await keepPictures(name, height: 620, answers: answers, until: path) { server in
                InviteForm(
                    scope: scope(server, role: MemberRole.owner), companyName: "Harbour Painting", newcomer: [],
                    prefersEmail: prefersEmail
                )
            }
        }
    }

    func testAWaitingInviteInBothThemes() async throws {
        let link: Invite = try decoded(invite("i3", "", "member", expires: ago(-160), kind: "link"))
        let email: Invite = try decoded(
            invite(
                "i1", "casey@example.com", "member", expires: ago(-120),
                note: "You'll be on the Birch Lane job with Sam."
            )
        )
        for (name, invite) in [("team waiting link", link), ("team waiting email", email)] {
            try await keepPictures(name, height: 620, answers: answers, until: "GET /v1/numbers/access/newcomer") { server in
                InviteSheet(
                    scope: scope(server, role: MemberRole.owner), companyName: "Harbour Painting", invite: invite,
                    name: invite.name ?? invite.email, onChanged: {}
                )
            }
        }
    }

    func testTheTeamPageInBothThemes() async throws {
        let company = try company()
        for (name, role) in [("team", MemberRole.owner), ("team member", MemberRole.member)] {
            try await keepPictures(
                name, height: 1700, answers: answers, until: "GET /v1/company/ownership"
            ) { server in
                page {
                    TeamSectionView(
                        scope: scope(server, role: role), company: company, onRefreshCompany: {}, onCompanyUpdated: { _ in },
                        onOpenPlans: {}
                    )
                }
            }
        }
    }

    func testTheDevicesPageInBothThemes() async throws {
        try await keepPictures(
            "devices", height: 1700, answers: answers, until: "GET /v1/members/sessions"
        ) { server in
            page { DevicesSectionView(scope: scope(server, role: MemberRole.owner)) }
        }
        func device(_ client: String, _ place: String, _ hours: Double) -> FoldedDevice {
            FoldedDevice(
                sessionIds: [place],
                name: deviceClientLabel(client),
                client: client,
                location: "\(place), Ontario, CA",
                lastActiveAt: ago(hours),
                isCurrent: false
            )
        }
        let sam = TeammateDevices(
            memberId: "m2",
            name: "Sam Rivera",
            devices: [
                device(SessionClient.ios, "Hamilton", 0.2),
                device(SessionClient.web, "Toronto", 26),
                device(SessionClient.android, "Kingston", 500),
            ]
        )
        try await keepPictures("teammate devices", height: 700) { _ in
            TeammateDevicesSheet(teammate: sam, isWorking: false, error: nil, onSignOut: {}, onDismiss: {})
        }
    }

    private func page<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
        .background(BrandColor.canvas)
    }
}
