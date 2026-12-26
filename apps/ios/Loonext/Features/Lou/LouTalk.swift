import Foundation
import Observation

/// The questions asked in this sitting. They live here and nowhere else, so opening a record and
/// coming back finds the answer still there, and signing out forgets it. An answer still arrives
/// for somebody who left the tab.
@MainActor
@Observable
final class LouTalk {
    private static var talks: [String: LouTalk] = [:]

    static func of(_ companyId: String) -> LouTalk {
        if let kept = talks[companyId] { return kept }
        let talk = LouTalk(companyId: companyId)
        talks[companyId] = talk
        return talk
    }

    static func forgetAll() {
        talks.removeAll()
    }

    /// Whether the workspace lets Lou answer, once that is known. Settings, Lou changes it too.
    var isOn: Bool?
    private(set) var turns: [LouTurn] = []

    var isWaiting: Bool { turns.contains { $0.result == nil } }

    @ObservationIgnored private let companyId: String

    private init(companyId: String) {
        self.companyId = companyId
    }

    func ask(_ question: String, through api: ApiClient) async {
        await send(LouTurn(id: UUID(), question: question), through: api)
    }

    func askAgain(_ turn: LouTurn, through api: ApiClient) async {
        await send(LouTurn(id: turn.id, question: turn.question), through: api)
    }

    func clear() {
        turns.removeAll()
    }

    private func send(_ asked: LouTurn, through api: ApiClient) async {
        let earlier = turns.compactMap { turn in
            turn.id == asked.id ? nil : turn.result?.answer.map { LouExchange(question: turn.question, answer: $0) }
        }
        if let index = turns.firstIndex(where: { $0.id == asked.id }) {
            turns[index] = asked
        } else {
            turns.append(asked)
        }
        let result: LouAnswer
        do {
            result = try await api.post(
                "/v1/lou/ask",
                body: LouQuestion(question: asked.question, earlier: Array(earlier.suffix(askLouEarlierMax))),
                companyId: companyId
            )
        } catch {
            result = LouAnswer(reason: "unavailable")
        }
        if let index = turns.firstIndex(where: { $0.id == asked.id }) { turns[index].result = result }
    }
}

/// The one sentence shown instead of an answer.
func askLouFailureKey(_ reason: String?) -> String {
    switch reason {
    case "disabled": "shell.louAskOff"
    case "rate_limited": "shell.louAskTooFast"
    case "over_cap": "shell.louLimitReached"
    case "subscription_inactive": "thread.louPausedForBilling"
    case "unusable_output": "shell.louAskUnclear"
    default: "shell.louAskFailed"
    }
}

/// Whether asking the same thing again can end differently.
func canAskAgain(_ reason: String?) -> Bool {
    ["model_error", "unavailable", "rate_limited"].contains(reason)
}
