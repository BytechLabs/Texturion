import SwiftUI

/// The 30-day guarantee, where the plan is cancelled. Below that card, so leaving never moves.
struct MoneyBackCard: View {
    let scope: SettingsScope
    let moneyBack: MoneyBack
    let onRefreshCompany: @MainActor () -> Void

    @State private var confirming = false
    @State private var pending = false
    @State private var error: String?
    /// The answer is known before the workspace has been read again.
    @State private var askedNow: String?

    @Environment(\.appLocale) private var appLocale

    private var askedAt: String? { askedNow ?? moneyBack.asked_at }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func day(_ iso: String) -> String {
        TimestampFormat.longDate(iso, locale: appLocale) ?? ""
    }

    var body: some View {
        SettingsCard(title: t("settings.moneyBackTitle"), anchor: "money-back") {
            if let askedAt {
                Text(t("settings.moneyBackAsked", ["date": day(askedAt)]))
                    .font(.golos(15))
            } else {
                Text(t("settings.moneyBackOffer", ["date": day(moneyBack.until)]))
                    .font(.golos(15))
                Button(t("settings.moneyBackAction")) { confirming = true }
                    .buttonStyle(.secondary)
            }
        }
        .sheet(isPresented: $confirming) { confirmation }
    }

    private var confirmation: some View {
        ConfirmSheet(
            title: t("settings.moneyBackConfirmTitle"),
            message: t("settings.moneyBackConfirmBody"),
            confirmLabel: t("settings.moneyBackAction"),
            pending: pending,
            error: error,
            dismissLabel: t("thread.notNow"),
            onConfirm: { ask() },
            onDismiss: { confirming = false }
        )
    }

    private func ask() {
        pending = true
        error = nil
        Task {
            defer { pending = false }
            do {
                askedNow = try await scope.repo.askMoneyBack(scope.companyId).money_back.asked_at
                confirming = false
                onRefreshCompany()
            } catch {
                self.error = error.userMessage
            }
        }
    }
}
