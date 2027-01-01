import Foundation
import Observation

/// What the server wants proved before it does something.
struct ProofDemand: Sendable, Equatable {
    let kind: HandoverConfirmation.Kind
    /// The server's own name for what is being proved.
    let action: String
    let companyId: String
}

/// What happens between "that needs proof" and the request going out again.
///
/// The server asks for a code before it deletes for good or lets somebody in as an admin, and once
/// somebody deletes a lot in an hour. Any screen can meet it, so no screen handles it: `ApiClient`
/// stops here, `ProofPrompt` asks, and the same request is sent once more.
@MainActor
@Observable
final class ProofDesk {
    static let shared = ProofDesk()

    private(set) var demand: ProofDemand?
    /// Goes up when a recovery code turned two-factor off, so the account page reads it again.
    var recoveries = 0
    /// Set while something on the screen can ask.
    var canAsk = false

    @ObservationIgnored private var waiting: [CheckedContinuation<Bool, Never>] = []

    var waitingCount: Int { waiting.count }

    /// True once proof was given, false when the person closed the prompt, nil when nothing on the
    /// screen can ask. Several requests refused at once share one question.
    func ask(_ wanted: ProofDemand) async -> Bool? {
        guard canAsk else { return nil }
        return await withCheckedContinuation { continuation in
            waiting.append(continuation)
            if demand == nil { demand = wanted }
        }
    }

    func answer(_ given: Bool) {
        let asked = waiting
        waiting = []
        demand = nil
        for continuation in asked { continuation.resume(returning: given) }
    }
}
