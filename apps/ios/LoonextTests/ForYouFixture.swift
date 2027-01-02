import Foundation
import SwiftUI

@testable import Loonext

/// A full working day, the same one the website's and Android's pictures show.
@MainActor
struct ForYouFixture {
    let now: Date

    init(now: Date = Date()) {
        self.now = now
    }

    func ago(_ minutes: Double) -> String { encodeDueAt(now.addingTimeInterval(-minutes * 60)) }

    private func later(_ days: Int, hour: Int) -> String {
        let calendar = Calendar.current
        let day = calendar.date(byAdding: .day, value: days, to: now) ?? now
        return encodeDueAt(calendar.date(bySettingHour: hour, minute: 0, second: 0, of: day) ?? day)
    }

    private func day(_ days: Int) -> String {
        taskDateKey(Calendar.current.date(byAdding: .day, value: days, to: now) ?? now)
    }

    func content() throws -> ForYouContent {
        ForYouContent(
            forYou: try forYou(),
            spamReview: [],
            moneyOwed: try moneyOwed(),
            quotes: try quotes(),
            recentCalls: try recentCalls(),
            responseTime: try responseTime(),
            satisfaction: try satisfaction(),
            pipeline: try pipeline(),
            leadSources: try leadSources()
        )
    }

    func forYou() throws -> ForYou {
        try decode(
            """
            {"text_alerts":[{"conversation_id":"c1","kind":"text_failed",
              "contact":{"id":"p1","name":"Jake Thompson","phone_e164":"+14155560144"}}],
             "follow_ups":[{"conversation_id":"c2","status":"open",
              "contact":{"id":"p2","name":"Priya Natarajan","phone_e164":"+14155560122"},
              "last_message_at":"\(ago(6000))","unread":false,"due_at":"\(ago(60))","note":"Chase the deck quote"}],
             "waiting_on_you":[{"conversation_id":"c3","status":"open",
              "contact":{"id":"p3","name":"Maria Alvarez","phone_e164":"+14155560111"},
              "assigned_user_id":"u1","last_message_at":"\(ago(1500))","unread":true,"has_overdue_task":false,"urgency":1,
              "last_message":{"id":"m3","direction":"inbound","created_at":"\(ago(1500))","has_attachments":false,
               "body":"Sounds good. One more thing, the upstairs bathroom faucet has really low pressure"}}],
             "my_tasks":[
              {"task_id":"t1","title":"Send Dana the estimate","due_on":"\(day(-1))","overdue":true,"customer":"Dana Whitcomb"},
              {"task_id":"t2","title":"Replace the shower valve","scheduled_at":"\(later(0, hour: 14))",
               "customer":"Jake Thompson","address":"12 Oak Street"},
              {"task_id":"t3","title":"Repipe the upstairs bath","scheduled_at":"\(later(3, hour: 9))",
               "customer":"Priya Natarajan","address":"4 Mill Road"},
              {"task_id":"t4","title":"Order the tiles"}],
             "triage":{"conversations":[{"conversation_id":"c4","status":"new",
               "contact":{"id":"p4","name":null,"phone_e164":"+14155560133"},"last_message_at":"\(ago(24))","unread":true,
               "last_message":{"id":"m4","direction":"inbound","created_at":"\(ago(24))","has_attachments":false,
                "body":"Hey do you guys do tankless installs? Ballpark for a 2 bath house?"}},
              {"conversation_id":"c5","status":"open","contact":{"id":"p5","name":"Leo Martin","phone_e164":"+14155560155"},
               "last_message_at":"\(ago(9000))","unread":true,"missed_call":{"at":"\(ago(40))","voicemail":false}}],
              "tasks":[
               {"task_id":"t5","title":"Swap the kitchen faucet","due_on":"\(day(-2))","overdue":true},
               {"task_id":"t6","title":"Replace the back steps","customer":"Maria Alvarez"},
               {"task_id":"t7","title":"Quote the fence","due_at":"\(later(2, hour: 15))"}]},
             "totals":{"waiting_on_you":1,"my_tasks":4,"triage_conversations":2,"triage_tasks":3,"follow_ups":1},
             "has_teammates":true}
            """
        )
    }

    /// The time a customer answered with, that somebody still has to book.
    func pickedTime(in conversationId: String) -> VisitOffer {
        VisitOffer(
            id: "o1", task_id: "t6", conversation_id: conversationId,
            times: [(2, 8), (3, 13), (4, 8)].map { days, hour in
                VisitOffer.Time(starts_at: later(days, hour: hour), ends_at: later(days, hour: hour + 2))
            },
            picked: 2
        )
    }

    private func moneyOwed() throws -> MoneyOwed {
        func owed(_ id: String, _ who: String, _ what: String, _ cents: Int, days: Double, _ rest: String) -> String {
            """
            {"id":"\(id)","conversation_id":"c-\(id)","contact_id":"k-\(id)","contact":{"name":"\(who)","phone_e164":"+14155560150"},
             "amount_cents":\(cents),"currency":"usd","description":"\(what)","status":"requested",
             "created_at":"\(ago(days * 24 * 60))",\(rest)}
            """
        }
        let rows = [
            owed("r1", "Maria Alvarez", "Water heater, second half", 45_000, days: 9, #""allowed_actions":["mark_paid","remind"]"#),
            owed("r2", "Sam Ortiz", "Drain clearing", 18_500, days: 4, #""allowed_actions":["mark_paid"],"reminded_at":"2026-01-05T09:00:00Z""#),
            owed("r3", "Lee Chan", "Bathroom rough-in", 120_000, days: 0, #""allowed_actions":["mark_paid"]"#),
        ]
        return try decode(
            """
            {"data":[\(rows.joined(separator: ","))],"total":3,"totals":[{"currency":"usd","amount_cents":183500}],
             "to_bill":[{"quote_id":"b1","conversation_id":"c-b1","amount_cents":62000,"currency":"usd",
              "description":"Replace the blower motor","done_at":"\(ago(60))","can_ask":true,
              "contact":{"name":"Rita Gagnon","phone_e164":"+14155560152"}}]}
            """
        )
    }

    private func quotes() throws -> [Quote] {
        func quote(_ id: String, _ who: String, _ what: String, _ cents: Int, _ status: String, days: Double) -> String {
            """
            {"id":"\(id)","conversation_id":"c-\(id)","amount_cents":\(cents),"currency":"usd","description":"\(what)",
             "status":"\(status)","sent_at":"\(ago(days * 24 * 60))","created_at":"\(ago(days * 24 * 60))",
             "allowed_actions":["remind"],"contact":{"name":"\(who)","phone_e164":"+14155560151"}}
            """
        }
        let prices = #"[{"name":"Pine","amount_cents":280000},{"name":"Cedar","amount_cents":415000}]"#
        let rows = [
            quote("q1", "Priya Natarajan", "New deck boards", 280_000, "viewed", days: 5)
                .replacingOccurrences(of: #""currency""#, with: #""options":\#(prices),"currency""#),
            quote("q2", "Ada Bell", "Paint the hallway", 64_000, "sent", days: 2),
            quote("q3", "Tom Reyes", "Fix the gate", 32_000, "viewed", days: 6)
                .replacingOccurrences(of: #"["remind"]"#, with: #"[],"reminded_at":"\#(ago(60))""#),
            quote("q4", "Nina Cole", "Stain the fence", 41_000, "sent", days: 1)
                .replacingOccurrences(of: #"["remind"]"#, with: #"["remind"],"failed_text":{"message_id":"m4","send_again":true}"#),
        ]
        return try decode("[\(rows.joined(separator: ","))]")
    }

    private func recentCalls() throws -> [Call] {
        try decode(
            """
            [{"id":"k1","call_session_id":"s1","caller_e164":"+14155560134","contact_name":"Dana Whitcomb",
              "conversation_id":"c1","outcome":"answered","direction":"inbound","forward_seconds":184,
              "started_at":"\(ago(90))"},
             {"id":"k2","call_session_id":"s2","caller_e164":"+14155560155","contact_name":"Leo Martin",
              "conversation_id":"c5","outcome":"missed","direction":"inbound","forward_seconds":0,
              "started_at":"\(ago(40))"},
             {"id":"k3","call_session_id":"s3","caller_e164":"+14155560145","contact_name":"Sam Ortiz",
              "conversation_id":"c8","outcome":"missed","direction":"outbound","forward_seconds":0,
              "started_at":"\(ago(240))"},
             {"id":"k3b","call_session_id":"s3b","caller_e164":"+14155560145","contact_name":"Sam Ortiz",
              "conversation_id":"c8","outcome":"missed","direction":"outbound","forward_seconds":0,
              "started_at":"\(ago(241))"},
             {"id":"k4","call_session_id":"s4","caller_e164":"+14155560122","contact_name":"Priya Natarajan",
              "conversation_id":"c2","outcome":"voicemail","voicemail_heard":false,"direction":"inbound","forward_seconds":0,
              "started_at":"\(ago(1500))"}]
            """
        )
    }

    private func responseTime() throws -> ResponseTimeReport {
        try decode(
            """
            {"window":{"days":30},"leads":14,"answered":12,"unanswered":2,"median_seconds":372,"p90_seconds":1840,
            "unanswered_customers":[
                {"conversation_id":"c20","contact":{"id":"p20","name":"Ella Novak","phone_e164":"+14155560188"},"opened_at":"\(ago(2 * 1440))"},
                {"conversation_id":"c21","contact":{"id":"p21","name":null,"phone_e164":"+14155560189"},"opened_at":"\(ago(9 * 1440))"}],
             "business_hours":{"leads":10,"answered":10,"median_seconds":240},
             "after_hours":{"leads":4,"answered":2,"median_seconds":5400},
             "by_number":[
              {"phone_number_id":"n2","number_e164":"+14155560177","label":"Truck line","leads":5,"answered":4,"median_seconds":660},
              {"phone_number_id":"n1","number_e164":"+14155560100","leads":9,"answered":8,"median_seconds":300}],
             "by_member":null,"per_member_enabled":false,
             "baseline":{"leads":5,"answered":5,"median_seconds":10800},"baseline_unavailable":null,
             "improved_by_seconds":10428,
             "split_truncated":false,"split_row_limit":0}
            """
        )
    }

    private func satisfaction() throws -> SatisfactionReport {
        try decode(
            """
            {"window":{"days":30},"asked":20,"answered":12,"average":4.6,"sample_too_small":false,"minimum_sample":5,
             "distribution":{"5":9,"4":2,"2":1},"poor":1,
             "poor_jobs":[{"task_id":"t9","score":2,"title":"Fix the kitchen tap"}],
             "by_member":null,"per_member_enabled":false,
             "baseline":{"since":"","until":"","answered":9,"average":4.1},"improved_by":0.5,"truncated":false,"row_limit":0}
            """
        )
    }

    private func pipeline() throws -> PipelineReportResponse {
        try decode(
            """
            {"days":30,"current":{"quoted":5,"won":1,"lost":1,"open":3,"median_days_to_win":null,"decided":[
              {"conversation_id":"q1","outcome":"lost","at":"\(ago(4320))","contact":{"id":"p11","name":"Hank Howell","phone_e164":"+14155560190"},
               "description":"Repipe the basement","decline_reason":"Went with somebody cheaper","amount_cents":240000,"highest_cents":310000,"currency":"usd"},
              {"conversation_id":"q2","outcome":"won","at":"\(ago(7200))","contact":{"id":"p12","name":"June Park","phone_e164":"+14155560191"},
               "description":"New water heater","decline_reason":null,"amount_cents":185000,"highest_cents":null,"currency":"usd"}]},
             "previous":{"quoted":0,"won":0,"lost":0,"open":0,"median_days_to_win":null},
             "win_rate":null,"previous_win_rate":null}
            """
        )
    }

    private func leadSources() throws -> LeadSourceReport {
        try decode(
            """
            {"days":30,"widget":0,"unknown":2,"total":11,"coverage":0.8,"sources":[
             {"lead_source_id":"s1","name":"Google","by_number":6,"by_person":0,"total":6},
             {"lead_source_id":"s2","name":"Truck","by_number":3,"by_person":0,"total":3}]}
            """
        )
    }

    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    func arrangement(_ layout: DashboardLayout?, locale: String = "en") -> PageArrangement {
        PageArrangement(stored: layout, hidden: [], locale: locale, saveLayout: { _, _ in }, saveHidden: { _ in })
    }

    /// The page with nothing wired up. `lines` is off for a company with one number.
    func page(
        _ content: ForYouContent,
        layout: DashboardLayout? = nil,
        lines: Bool = true,
        locale: String = "en",
        askingForReferral: Bool = false
    ) -> some View {
        var options: [LineOption] = []
        if lines {
            options = [
                LineOption(id: nil, label: AppStrings.translate(locale, "inbox.forYouAllNumbers")),
                LineOption(id: "n1", label: "Main office, (415) 556-0100"),
                LineOption(id: "n2", label: "Emergency, (415) 556-0177"),
            ]
        }
        var moment = ReferralMoment()
        moment.ask = askingForReferral
        moment.customers = 12
        return ForYouPage(
            content: content,
            actions: ForYouActions(
                openConversation: { _ in },
                openTask: { _ in },
                openTasks: { _ in },
                openCalls: {},
                openUnanswered: {},
                openLeadSources: {},
                completeTask: { _ in },
                finishReminder: { _ in },
                answerSpamReview: { _, _ in },
                pickReportDays: { _ in },
                payments: nil,
                quotes: nil
            ),
            arrangement: arrangement(layout, locale: locale),
            oneLine: false,
            header: ForYouHeader(
                unread: true,
                onOpenNotifications: {},
                lines: options,
                line: nil,
                onLine: { _ in },
                canArrange: true,
                onArrange: {}
            ),
            onRefresh: {},
            banner: { EmptyView() },
            referral: {
                ReferralAskCard(
                    moment: moment,
                    referrals: ReferralsView(code: "ABCD2345", link: "https://loonext.com/?ref=ABCD2345"),
                    onAnswered: {}
                )
            }
        )
    }
}
