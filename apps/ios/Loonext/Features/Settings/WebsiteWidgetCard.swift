import SwiftUI
import UIKit

/// #232: the line of code an owner pastes into their own website, behind one row. The key is asked
/// for when the row is opened: it is a credential, not something the page needs.
@MainActor
struct WebsiteWidgetRow: View {
    let scope: SettingsScope
    let company: CompanyView
    let numbers: [PhoneNumberSummary]
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var isOpen = false
    @State private var isReplacing = false
    @State private var key: String?
    @State private var isPending = false
    @State private var error: String?

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsRowAnchor(anchor: "website-widget") {
            ItemRow(title: t("settings.widgetTitle"), onOpen: { isOpen = true })
        }
        .sheet(isPresented: $isOpen, onDismiss: { isReplacing = false }) {
            if isReplacing {
                replace
            } else {
                SettingSheet(title: t("settings.widgetTitle")) {
                    WidgetCode(scope: scope, company: company, key: $key)
                    WidgetLine(
                        scope: scope, company: company, numbers: numbers, onCompanyUpdated: onCompanyUpdated
                    )
                    // The one that breaks the old code stands away from the harmless ones.
                    if key != nil {
                        Button(t("settings.widgetRotate")) { isReplacing = true }
                            .buttonStyle(.secondary(BrandColor.destructive))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, 24)
                    }
                }
            }
        }
    }

    /// Every site that carries the old code loses its button, so it asks first.
    private var replace: some View {
        ConfirmSheet(
            title: t("settings.widgetRotate"),
            message: t("settings.widgetRotateWarning"),
            confirmLabel: t("settings.widgetRotateConfirm"),
            destructive: true,
            pending: isPending,
            error: error,
            onConfirm: { rotate() },
            onDismiss: { isReplacing = false }
        )
    }

    private func rotate() {
        isPending = true
        error = nil
        Task {
            do {
                key = try await scope.repo.rotateWidgetKey(scope.companyId).widget_key
                isReplacing = false
            } catch {
                self.error = error.userMessage
            }
            isPending = false
        }
    }
}

private struct WidgetCode: View {
    let scope: SettingsScope
    let company: CompanyView
    @Binding var key: String?

    @Environment(\.appLocale) private var appLocale

    @State private var error: String?
    @State private var attempt = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let key {
                WidgetHandout(snippet: widgetSnippet(
                    key: key, locale: company.locale, color: company.widget_color, side: company.widget_side
                ))
            } else if let error {
                LoadError(message: error, variant: .inline) {
                    self.error = nil
                    attempt += 1
                }
            } else {
                CenteredLoading().frame(maxWidth: .infinity, minHeight: 160)
            }
        }
        .task(id: attempt) {
            guard key == nil else { return }
            do {
                key = try await scope.repo.widgetKey(scope.companyId).widget_key
            } catch {
                if !Task.isCancelled { self.error = error.userMessage }
            }
        }
    }
}

/// The line, to paste or to send to whoever looks after the website.
struct WidgetHandout: View {
    let snippet: String

    @Environment(\.appLocale) private var appLocale

    @State private var isCopied = false

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(t("settings.widgetPaste"))
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            Text(snippet)
                .font(.system(.footnote, design: .monospaced))
                .foregroundStyle(BrandColor.ink)
                .textSelection(.enabled)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(BrandColor.inset, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .padding(.vertical, 12)
            HStack(spacing: 8) {
                copyButton
                // To whoever looks after the website, which is seldom the person holding this phone.
                ShareLink(item: [
                    t("settings.widgetEmailAsk"), snippet, t("settings.widgetEmailWhy"),
                ].joined(separator: "\n\n")) {
                    Text(t("settings.widgetShare"))
                }
                .buttonStyle(.secondary)
            }
        }
    }

    private var copyButton: some View {
        Button(t(isCopied ? "settings.widgetCopied" : "settings.widgetCopy")) {
            Haptics.tap()
            UIPasteboard.general.string = snippet
            isCopied = true
        }
        .buttonStyle(.filled)
    }
}

/// Which number website messages land on. Not a question for a workspace with one.
private struct WidgetLine: View {
    let scope: SettingsScope
    let company: CompanyView
    let numbers: [PhoneNumberSummary]
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var isSaving = false
    @State private var error: String?

    private var routable: [PhoneNumberSummary] {
        numbers.filter { $0.status == NumberStatus.active && $0.number_e164?.isEmpty == false }
    }

    var body: some View {
        if routable.count > 1, let first = routable.first {
            let label = AppStrings.translate(appLocale, "settings.widgetLineLabel")
            VStack(alignment: .leading, spacing: 8) {
                Text(label)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                SelectField(
                    options: options(first),
                    selected: routable.first { $0.id == company.widget_number_id }?.id,
                    label: label,
                    enabled: !isSaving,
                    fillsWidth: true,
                    onSelect: { save($0) }
                )
                InlineError(error)
            }
            .padding(.top, 20)
        }
    }

    /// The server's default is the oldest active number, and the list arrives oldest first.
    private func options(_ first: PhoneNumberSummary) -> [SelectOption<String?>] {
        let offered = choicesBesideDefault(
            routable.map(\.id), default: first.id, stored: company.widget_number_id
        )
        let named = AppStrings.translate(
            appLocale, "settings.widgetLineDefaultNamed", ["number": formatPhone(first.number_e164)]
        )
        return [SelectOption<String?>(nil, title: named, copyValue: first.number_e164)]
            + routable.filter { offered.contains($0.id) }.map {
                SelectOption<String?>($0.id, title: formatPhone($0.number_e164), copyValue: $0.number_e164)
            }
    }

    private func save(_ numberId: String?) {
        isSaving = true
        error = nil
        Task {
            do {
                // Null is a real answer here: back to the oldest active number.
                let patch = JSONValue.object([
                    "widget_number_id": numberId.map { JSONValue.string($0) } ?? .null
                ])
                onCompanyUpdated(try await scope.repo.updateCompany(scope.companyId, patch: patch))
            } catch {
                self.error = error.userMessage
            }
            isSaving = false
        }
    }
}

/// The one line an owner pastes into their own website.
///
/// Hand-port of `apps/web/src/lib/marketing/widget-snippet.ts`, INCLUDING the
/// part that looks like superstition: the closing tag is assembled from the tag
/// name rather than written out. Swift has no bundler that would embed this
/// source into a page, so the parser hazard that forced it on web cannot bite
/// here — but the three builders have to produce byte-identical markup, and the
/// cheapest way to keep them identical is to keep them the same shape. A future
/// edit lands on all three or none.
///
/// The origin is the constant the push deep links already use: whatever host
/// this build talks to is the host serving widget.js.
func widgetSnippet(
    key: String, locale: String? = nil, color: String? = nil, side: String? = nil
) -> String {
    let tag = "script"
    // #228: the WORKSPACE's language, so a visitor reading the business's own
    // site gets the business's own language. widget.js is served raw to a
    // third-party page with no way to ask us anything before it paints, so this
    // has to arrive as an attribute. Emitted only for a non-default locale — an
    // English workspace's snippet stays the one line it always was.
    let lang = (locale != nil && locale != MessageLocale.en)
        ? " data-lang=\"\(locale!)\""
        : ""
    let accent = color.map { " data-accent=\"\($0)\"" } ?? ""
    let corner = side == "left" ? " data-side=\"left\"" : ""
    return "<\(tag) src=\"\(PushLink.appOrigin)/widget.js\" data-key=\"\(key)\"\(lang)\(accent)\(corner) defer></\(tag)>"
}
