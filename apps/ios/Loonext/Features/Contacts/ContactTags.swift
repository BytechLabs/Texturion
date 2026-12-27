import SwiftUI

/// The tags a customer carries, in the Edit form: the same list the conversations use.
struct ContactTagsField: View {
    let tags: [ContactTag]
    let available: [Tag]
    let onAdd: (_ tagId: String?, _ name: String?) async throws -> Void
    let onRemove: (_ tagId: String) async throws -> Void

    @State private var creating = false
    @State private var draft = ""
    @State private var work = ContactFormWork()

    @Environment(\.appLocale) private var appLocale

    private var unattached: [Tag] {
        available.filter { tag in !tags.contains { $0.id == tag.id } }
    }

    var body: some View {
        ContactFormField(label: text("contactsTasks.tagsHeading")) {
            WrappingRows(spacing: 6, lineSpacing: 0) {
                ForEach(tags, id: \.id) { tag in chip(tag) }
                if !creating { addMenu }
            }
            if creating {
                TextField(text("contactsTasks.tagFindOrCreate"), text: $draft)
                    .contactFormInput()
                ContactFormAdding(isReady: !draft.isBlank && !work.isBusy, onAdd: create, onCancel: stopCreating)
            }
            if let failure = work.failure { ContactFormError(text: failure) }
        }
        .disabled(work.isBusy)
    }

    private func chip(_ tag: ContactTag) -> some View {
        Button {
            work.run { try await onRemove(tag.id) }
        } label: {
            HStack(spacing: 6) {
                Text(tag.name).font(.golos(14))
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .medium))
            }
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(BrandColor.insetDeep, in: Capsule())
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.tagRemove", ["name": tag.name]))
    }

    private var addMenu: some View {
        Menu {
            ForEach(unattached, id: \.id) { tag in
                Button(tag.name) { work.run { try await onAdd(tag.id, nil) } }
            }
            Button(text("contactsTasks.tagNew")) { creating = true }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "plus").accessibilityHidden(true)
                Text(text("contactsTasks.tagAdd"))
            }
        }
        .menuStyle(.button)
        .buttonStyle(.secondary)
        .controlSize(.small)
        .frame(minHeight: 44)
    }

    private func create() {
        let name = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        work.run {
            try await onAdd(nil, name)
            stopCreating()
        }
    }

    private func stopCreating() {
        creating = false
        draft = ""
        work.failure = nil
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// "Merged from Jane Smith, Nov 2", and the way back for somebody who could have merged them.
struct MergedFromRow: View {
    let mergedFrom: MergedFrom
    let canUnmerge: Bool
    let onUnmerge: @MainActor () -> Void

    @State private var confirming = false

    @Environment(\.appLocale) private var appLocale

    private var name: String { describeContact(mergedFrom.name, mergedFrom.phone_e164) }

    private var mergedLine: TimedText {
        timedText(locale: appLocale) { time in
            AppStrings.translate(
                appLocale,
                "contactsTasks.mergedFromLine",
                ["name": name, "date": time(mergedFrom.merged_at)]
            )
        }
    }

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Text(mergedLine.visible)
            .spokenAs(mergedLine)
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted500)
            .frame(maxWidth: .infinity, alignment: .leading)
            if canUnmerge {
                Button(AppStrings.translate(appLocale, "contactsTasks.unmergeAction")) {
                    confirming = true
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
            }
        }
        .confirmDialog(
            AppStrings.translate(appLocale, "contactsTasks.unmergeTitle", ["name": name]),
            isPresented: $confirming,
            message: AppStrings.translate(appLocale, "contactsTasks.unmergeBody", ["name": name]),
            confirmLabel: AppStrings.translate(appLocale, "contactsTasks.unmergeConfirm"),
            tone: .standard
        ) {
            Haptics.confirm()
            onUnmerge()
        }
    }
}
