import Foundation

/// The server takes this many characters in a question to Lou, and this many earlier ones.
let askLouQuestionMax = 500
let askLouEarlierMax = 3

struct LouExchange: Codable, Sendable {
    let question: String
    let answer: String
}

struct LouQuestion: Codable, Sendable {
    let question: String
    let earlier: [LouExchange]
}

/// A record behind an answer. Mirrors `LouSource` in apps/api/src/lou/records.ts.
struct LouSource: Codable, Sendable {
    /// conversation, task, contact, call, payment, quote or file.
    let kind: String
    let id: String
    let conversation_id: String?
    let message_id: String?
    /// Empty for somebody without a name or a number.
    @Default<DefaultEmptyString> var title: String
    @Default<DefaultEmptyString> var text: String
    let at: String?
    /// Whether `at` is a day without a time.
    @Default<DefaultFalse> var all_day: Bool
    let amount_cents: Int?
    let currency: String?
}

struct LouAnswer: Codable, Sendable {
    let answer: String?
    @Default<DefaultEmptyList<LouSource>> var sources: [LouSource]
    /// Why there is no answer.
    let reason: String?

    init(answer: String? = nil, sources: [LouSource] = [], reason: String? = nil) {
        self.answer = answer
        self.sources = sources
        self.reason = reason
    }
}

/// One question of this sitting. `result` is nil while Lou is still looking.
struct LouTurn: Identifiable, Sendable {
    let id: UUID
    let question: String
    var result: LouAnswer?
}
