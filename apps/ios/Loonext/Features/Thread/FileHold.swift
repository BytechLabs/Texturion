import SwiftUI

/// A reported file somebody pressed, and what shows it again once it is released.
struct HeldFile {
    let id: String
    var onReleased: @MainActor () -> Void = {}
}

private struct ShowFileHoldKey: EnvironmentKey {
    static let defaultValue: @MainActor @Sendable (HeldFile) -> Void = { _ in }
}

extension EnvironmentValues {
    /// Says why a file is on hold. Any photo, recording or file on the screen calls it.
    var showFileHold: @MainActor @Sendable (HeldFile) -> Void {
        get { self[ShowFileHoldKey.self] }
        set { self[ShowFileHoldKey.self] = newValue }
    }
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

    @State private var held: HeldFile?
    @State private var isShown = false
    @Environment(\.appLocale) private var appLocale

    private var mayRelease: Bool {
        MemberRole.has(me.memberships.first { $0.company_id == companyId }?.role, Capability.settingsManage)
    }

    func body(content: Content) -> some View {
        content
            .environment(\.showFileHold) { file in
                held = file
                isShown = true
            }
            .alert(text("thread.fileOnHoldTitle"), isPresented: $isShown, presenting: held) { file in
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

    private func release(_ file: HeldFile) {
        Task {
            do {
                try await MessagingRepository(api: api).releaseAttachment(companyId: companyId, attachmentId: file.id)
                file.onReleased()
            } catch {
                AppRouter.shared.notice = ThreadNotice(id: AppRouter.newNoticeId(), text: error.userMessage)
            }
        }
    }

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}

/// What stands in a reported photo's place.
struct HeldPhoto: View {
    let id: String
    let name: String
    let onReleased: @MainActor () -> Void

    @Environment(\.showFileHold) private var showFileHold
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { showFileHold(HeldFile(id: id, onReleased: onReleased)) } label: {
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
    let id: String
    let name: String
    let onReleased: @MainActor () -> Void

    @Environment(\.showFileHold) private var showFileHold
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { showFileHold(HeldFile(id: id, onReleased: onReleased)) } label: {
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
