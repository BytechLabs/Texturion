import SwiftUI

/// The reported files of one screen.
@MainActor
@Observable
final class FileHolds {
    /// The one somebody asked about.
    var asked: AttachmentSummary?
    var isAsking = false
    private var found: [String: (listed: String?, isHeld: Bool)] = [:]

    /// What this screen found out itself wins over what its list says, until the list says
    /// something new: a tile that scrolls away and back starts from the list again.
    func isHeld(_ file: AttachmentSummary) -> Bool {
        if let own = found[file.id], own.listed == file.quarantined_at { return own.isHeld }
        return file.quarantined_at != nil
    }

    func set(_ file: AttachmentSummary, isHeld: Bool) {
        found[file.id] = (file.quarantined_at, isHeld)
    }

    /// Somebody pressed a file and it turned out to be on hold.
    func setAndExplain(_ file: AttachmentSummary) {
        set(file, isHeld: true)
        explain(file)
    }

    func explain(_ file: AttachmentSummary) {
        asked = file
        isAsking = true
    }
}

extension AttachmentSummary {
    @MainActor
    func isHeld(by holds: FileHolds?) -> Bool { holds?.isHeld(self) ?? (quarantined_at != nil) }
}

extension Error {
    /// #317: a file hidden by number access answers not_found on purpose, so this code on a
    /// file's link means that it was reported, and nothing else. Trying again won't open it.
    var isFileOnHold: Bool { (self as? ApiError)?.code == ApiErrorCode.forbidden }
}

extension View {
    /// Around a screen that shows files. An owner or admin may decide that a reported one was
    /// fine (D102).
    func fileHold(api: ApiClient, companyId: String, me: Me) -> some View {
        modifier(FileHoldModifier(api: api, companyId: companyId, me: me))
    }
}

private struct FileHoldModifier: ViewModifier {
    let api: ApiClient
    let companyId: String
    let me: Me

    @State private var holds = FileHolds()
    @Environment(\.appLocale) private var appLocale

    private var mayRelease: Bool {
        MemberRole.has(me.memberships.first { $0.company_id == companyId }?.role, Capability.settingsManage)
    }

    func body(content: Content) -> some View {
        content
            .environment(holds)
            .alert(text("thread.fileOnHoldTitle"), isPresented: $holds.isAsking, presenting: holds.asked) { file in
                if mayRelease {
                    Button(text("common.cancel"), role: .cancel) {}
                    Button(text("thread.releaseFile")) { release(file) }
                } else {
                    Button(text("common.close"), role: .cancel) {}
                }
            } message: { _ in
                Text(text("thread.fileOnHoldReason") + (mayRelease ? "" : " " + text("thread.fileOnHoldWho")))
            }
    }

    private func release(_ file: AttachmentSummary) {
        Task {
            do {
                try await MessagingRepository(api: api).releaseAttachment(companyId: companyId, attachmentId: file.id)
                holds.set(file, isHeld: false)
            } catch {
                AppRouter.shared.notice = ThreadNotice(id: AppRouter.newNoticeId(), text: error.userMessage)
            }
        }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}

/// What stands in a reported photo's place.
struct HeldPhoto: View {
    let file: AttachmentSummary
    let name: String

    @Environment(FileHolds.self) private var holds: FileHolds?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { holds?.explain(file) } label: {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(BrandColor.avatarTint)
                .overlay {
                    VStack(spacing: 4) {
                        HoldSign()
                        Text(AppStrings.translate(appLocale, "thread.fileOnHold"))
                            .font(.golos(12))
                            .foregroundStyle(NoteAmber.ink)
                            .multilineTextAlignment(.center)
                    }
                    .padding(4)
                }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name + ", " + AppStrings.translate(appLocale, "thread.fileOnHold"))
    }
}

/// What stands in the place of any other reported file.
struct HeldFileRow: View {
    let file: AttachmentSummary
    let name: String

    @Environment(FileHolds.self) private var holds: FileHolds?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { holds?.explain(file) } label: {
            HStack(spacing: 10) {
                HoldSign()
                VStack(alignment: .leading, spacing: 0) {
                    Text(name)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.ink)
                        .lineLimit(1)
                    Text(AppStrings.translate(appLocale, "thread.fileOnHold"))
                        .font(.golos(12))
                        .foregroundStyle(NoteAmber.ink)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(minHeight: 48)
            .background(BrandColor.avatarTint, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.bottom, 4)
    }
}

private struct HoldSign: View {
    var body: some View {
        Image(systemName: "exclamationmark.shield")
            .font(.scaled(IconSize.standard))
            .foregroundStyle(NoteAmber.ink)
            .accessibilityHidden(true)
    }
}
