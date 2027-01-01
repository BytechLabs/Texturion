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
    @State private var amount = ""
    @State private var work = ""
    /// Nil until somebody presses it.
    @State private var remindChoice: Bool?
    @State private var lastReminded = false
    @State private var busy = false
    @State private var problem: String?

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var cents: Int? {
        guard let typed = parsePaymentAmountToCents(amount, locale: appLocale), typed > 0 else { return nil }
        return typed
    }

    private var trimmedWork: String { work.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var autoRemind: Bool { remindChoice ?? lastReminded }

    private var sendLabel: String {
        if busy { return t("quotes.sending") }
        guard let cents else { return t("quotes.sendQuote") }
        let money = formatMoneyIn(cents, currency, audience: currency, locale: appLocale)
        return t("quotes.sendFor", ["amount": money])
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(t("quotes.amountLabel"), text: $amount)
                        .keyboardType(.decimalPad)
                    TextField(t("quotes.descriptionLabel"), text: $work, axis: .vertical)
                    RemindChoice(isOn: Binding(get: { autoRemind }, set: { remindChoice = $0 }))
                } footer: {
                    Text(t("quotes.expiresInDays", ["days": String(Quotes.expiryDays)]))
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
        .task { lastReminded = (try? await quotes.lastReminded(companyId: companyId)) ?? false }
        .onChange(of: [amount, work]) { problem = nil }
        .interactiveDismissDisabled(busy || !amount.isEmpty || !trimmedWork.isEmpty)
    }

    private func save(sendNow: Bool) async {
        guard let cents else {
            problem = t("quotes.needAmount")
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
                amountCents: cents, description: trimmedWork, expiresAt: Quotes.defaultExpiry(),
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
