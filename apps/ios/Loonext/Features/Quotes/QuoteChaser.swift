import SwiftUI

/// What For you does about a quote nobody has answered: texts the customer, or notes a yes heard on the
/// phone (D223, D270).
@MainActor
@Observable
final class QuoteChaser {
    enum Step: Equatable {
        /// The text that carried it, which never arrived.
        case sendAgain(messageId: String)
        case remind
        case saidYes

        var id: String {
            switch self {
            case .sendAgain: return "again"
            case .remind: return "remind"
            case .saidYes: return "accept"
            }
        }
    }

    private let quotes: QuotesApi
    let companyId: String
    /// Whether this member may text customers at all.
    let canText: Bool
    /// Runs after every try: a refusal means the customer or somebody else got there first.
    private let onChanged: @MainActor () async -> Void

    /// The quote being changed, so its row waits.
    private(set) var busyId: String?
    /// The one whose text is on its way out.
    private(set) var textingId: String?

    init(quotes: QuotesApi, companyId: String, canText: Bool, onChanged: @escaping @MainActor () async -> Void) {
        self.quotes = quotes
        self.companyId = companyId
        self.canText = canText
        self.onChanged = onChanged
    }

    /// What there is to do about it now. A quote that never arrived has nothing to remind anybody of.
    func steps(for quote: Quote) -> [Step] {
        let allowed = quote.allowed_actions ?? []
        var steps: [Step] = []
        if let failed = quote.failed_text {
            if failed.send_again, canText { steps.append(.sendAgain(messageId: failed.message_id)) }
        } else if allowed.contains("remind") {
            steps.append(.remind)
        }
        if allowed.contains("accept") { steps.append(.saidYes) }
        return steps
    }

    /// `name` is the customer's, since the list holds more than one. `option` says which of several prices.
    func take(_ step: Step, on quote: Quote, name: String?, option: Int? = nil, locale: String?) {
        guard busyId == nil else { return }
        if step != .saidYes { textingId = quote.id }
        carryOut(quote, locale: locale) {
            switch step {
            case .sendAgain(let messageId):
                _ = try await MessagingRepository(api: self.quotes.api)
                    .retry(companyId: self.companyId, messageId: messageId)
            case .remind:
                try await self.quotes.remind(companyId: self.companyId, quoteId: quote.id)
            case .saidYes:
                try await self.quotes.decide(
                    companyId: self.companyId, quoteId: quote.id, action: "accept", option: option
                )
                self.offerUndo(quote, name: name, locale: locale)
            }
        }
    }

    /// It asks nothing first, so a slip is only undone.
    private func offerUndo(_ quote: Quote, name: String?, locale: String?) {
        let said = name.map { AppStrings.translate(locale, "quotes.nameSaidYes", ["name": $0]) }
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: said ?? AppStrings.translate(locale, "quotes.markAccepted"),
            locale: locale,
            undo: {
                self.carryOut(quote, locale: locale) {
                    try await self.quotes.decide(companyId: self.companyId, quoteId: quote.id, action: "undo-acceptance")
                }
            }
        )
    }

    private func carryOut(_ quote: Quote, locale: String?, _ step: @escaping @MainActor () async throws -> Void) {
        busyId = quote.id
        Task { @MainActor in
            do {
                try await step()
            } catch {
                AppRouter.shared.say(error.userMessage(locale ?? MessageLocale.en))
            }
            await onChanged()
            busyId = nil
            textingId = nil
        }
    }
}
