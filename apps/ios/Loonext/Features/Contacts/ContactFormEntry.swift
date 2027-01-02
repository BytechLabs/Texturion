import SwiftUI

/// What a number or an address without a label of its own is called.
func contactEntryLabel(_ label: String?, or key: String, locale: String?) -> String {
    guard let label, !label.isBlank else { return AppStrings.translate(locale, key) }
    return label
}

/// One change at a time, and why the last one didn't work, in the server's own words.
@MainActor
@Observable
final class ContactFormWork {
    private(set) var isBusy = false
    var failure: String?

    func run(_ change: @escaping @MainActor () async throws -> Void) {
        guard !isBusy else { return }
        isBusy = true
        failure = nil
        Task {
            do {
                try await change()
            } catch {
                failure = error.userMessage
            }
            isBusy = false
        }
    }
}

/// One of several numbers or addresses in the Edit form, with what can be done to it in its menu.
struct ContactFormEntry<Actions: View>: View {
    let label: String
    let value: String
    var note: String?
    let menuLabel: String
    @ViewBuilder let actions: Actions

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            ContactDetailText(label: label, value: value, note: note)
            Menu { actions } label: {
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.standard, inside: 44))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(menuLabel)
            .accessibilityValue(value)
        }
    }
}

struct ContactFormAddButton: View {
    let title: String
    let action: @MainActor () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: "plus").accessibilityHidden(true)
                Text(title)
            }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
    }
}

/// Under the fields of a number, an address or a tag that is being added.
struct ContactFormAdding: View {
    let isReady: Bool
    let onAdd: @MainActor () -> Void
    let onCancel: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        WrappingRows(spacing: 8) {
            Button(AppStrings.translate(appLocale, "contactsTasks.add"), action: onAdd)
                .disabled(!isReady)
            Button(AppStrings.translate(appLocale, "common.cancel"), action: onCancel)
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
    }
}
