import SwiftUI

struct MoneyBackAsked: View {
    let at: String

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Text(
            AppStrings.translate(
                appLocale,
                "settings.moneyBackAsked",
                ["date": TimestampFormat.longDate(at, locale: appLocale) ?? ""]
            )
        )
        .font(.golos(15))
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// The 30-day guarantee, where the plan is cancelled. Below that card, so leaving never moves.
struct MoneyBackCard: View {
    let scope: SettingsScope
    let moneyBack: MoneyBack
    let onAsked: @MainActor (MoneyBack) -> Void

    @State private var confirming = false
    @State private var pending = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func day(_ iso: String) -> String {
        TimestampFormat.longDate(iso, locale: appLocale) ?? ""
    }

    var body: some View {
        SettingsCard(title: t("settings.moneyBackTitle"), anchor: "money-back") {
            if let askedAt = moneyBack.asked_at {
                MoneyBackAsked(at: askedAt)
            } else {
                Text(t("settings.moneyBackOffer", ["date": day(moneyBack.until)]))
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.muted600)
                    .fixedSize(horizontal: false, vertical: true)
                Button(t("settings.moneyBackAction")) { confirming = true }
                    .buttonStyle(.secondary)
                    .padding(.top, 12)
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
                let answer = try await scope.repo.askMoneyBack(scope.companyId).money_back
                confirming = false
                onAsked(answer)
            } catch {
                self.error = error.userMessage
            }
        }
    }
}
