import SwiftUI

/// D233: a price for a customer, from their own page. It goes out as a text in
/// their conversation, which is where `onSaved` lands to watch for the answer.
struct QuoteCustomerSheet: View {
    let quotes: QuotesApi
    let companyId: String
    let contactId: String
    let customerName: String
    let currency: BillingCurrency
    let onSaved: @MainActor (_ conversationId: String) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss
    @State private var prices = [TypedPrice()]
    @State private var work = ""
    /// Nil until somebody presses it.
    @State private var remindChoice: Bool?
    @State private var lastReminded = false
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var isOnWork: Bool

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var read: ReadPrices { readPrices(prices, locale: appLocale) }

    private var isTyped: Bool {
        prices.contains { !$0.name.isEmpty || !$0.amount.isEmpty } || !trimmedWork.isEmpty
    }

    private var trimmedWork: String { work.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var autoRemind: Bool { remindChoice ?? lastReminded }

    private var sendLabel: String {
        if busy { return t("quotes.sending") }
        guard let price = read.label(currency, locale: appLocale) else { return t("quotes.sendQuote") }
        return t("quotes.sendFor", ["amount": price])
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(t("quotes.descriptionLabel"), text: $work, axis: .vertical)
                        .focused($isOnWork)
                    QuotePrices(prices: $prices)
                    RemindChoice(isOn: Binding(get: { autoRemind }, set: { remindChoice = $0 }))
                } footer: {
                    Text(expiryNote(prices, locale: appLocale))
                }
                Section {
                    InlineError(problem)
                    Button(sendLabel) { Task { await save(sendNow: true) } }
                        .buttonStyle(.filled)
                        .disabled(busy)
                    Button(t("quotes.saveDraft")) { Task { await save(sendNow: false) } }
                        .buttonStyle(.secondary)
                        .disabled(busy)
                }
                .listRowSeparator(.hidden)
                .listRowBackground(Color.clear)
            }
            .navigationTitle(t("quotes.quoteFor", ["name": customerName]))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(t("common.cancel")) { dismiss() }.disabled(busy)
                }
            }
        }
        .task {
            isOnWork = true
            lastReminded = (try? await quotes.lastReminded(companyId: companyId)) ?? false
        }
        .onChange(of: prices) { problem = nil }
        .onChange(of: work) { problem = nil }
        .interactiveDismissDisabled(busy || isTyped)
    }

    private func save(sendNow: Bool) async {
        let read = read
        guard let cents = read.amountCents, read.missing == nil else {
            problem = t(read.missing ?? "quotes.needAmount")
            return
        }
        guard !trimmedWork.isEmpty else {
            problem = t("quotes.needDescription")
            return
        }
        problem = nil
        busy = true
        defer { busy = false }
        do {
            let quote = try await quotes.create(
                companyId: companyId, contactId: contactId,
                amountCents: cents, options: read.options, description: trimmedWork, expiresAt: Quotes.defaultExpiry(),
                autoRemind: autoRemind
            )
            if sendNow { await send(quote.id) }
            onSaved(quote.conversation_id)
        } catch {
            problem = error.userMessage(appLocale)
        }
    }

    /// A price that can't be texted is saved, and waits in the conversation with its Send button.
    private func send(_ quoteId: String) async {
        do {
            _ = try await quotes.send(companyId: companyId, quoteId: quoteId)
            Haptics.confirm()
        } catch {
            AppRouter.shared.say(error.userMessage(appLocale))
        }
    }
}
