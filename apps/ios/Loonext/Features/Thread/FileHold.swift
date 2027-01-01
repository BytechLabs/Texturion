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
struct FileOnHold: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 4) {
            Image(systemName: "exclamationmark.shield")
                .font(.scaled(IconSize.standard))
                .accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, "thread.fileOnHold"))
                .font(.golos(12))
        }
        .foregroundStyle(BrandColor.muted600)
        .padding(4)
    }
}
