import SwiftUI

private func isExpired(_ invite: Invite, now: Date = Date()) -> Bool {
    guard let expires = parseWireTimestamp(invite.expires_at) else { return true }
    return expires < now
}

private func inviteShareText(company: String, link: String, locale: String?) -> String {
    AppStrings.translate(locale, "settingsMore.inviteShareText", ["company": company, "link": link])
}

/// Somebody invited who hasn't joined yet. Pressing them opens what can still be changed.
@MainActor
struct InviteRow: View {
    let scope: SettingsScope
    let companyName: String
    let invite: Invite
    let onChanged: @MainActor () -> Void

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var name: String { invite.name ?? invite.email }

    var body: some View {
        ItemRow(
            title: name,
            detail: plainText(roleLabel(invite.role, appLocale)),
            onOpen: { isOpen = true },
            leading: {
                Image(systemName: invite.isLink ? "link" : "envelope")
                    .font(.scaled(IconSize.standard, inside: 36))
                    .foregroundStyle(BrandColor.muted600)
                    .frame(width: 36, height: 36)
                    .background(BrandColor.avatarTint, in: Circle())
                    .accessibilityHidden(true)
            },
            sign: {
                if isExpired(invite) {
                    StatusPill(
                        label: t("settingsMore.inviteExpired"), tone: .warn,
                        systemImage: "exclamationmark.triangle"
                    )
                } else {
                    StatusPill(label: t("settingsMore.inviteWaiting"), tone: .neutral)
                }
            }
        )
        .sheet(isPresented: $isOpen) {
            InviteSheet(scope: scope, companyName: companyName, invite: invite, name: name, onChanged: onChanged)
        }
    }
}

@MainActor
struct InviteSheet: View {
    let scope: SettingsScope
    let companyName: String
    let invite: Invite
    let name: String
    let onChanged: @MainActor () -> Void

    @State private var busy = false
    @State private var failure: String?
    /// What the phone's share sheet offers. It takes this sheet's place, so nothing opens over it.
    @State private var sharing: String?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private var expired: Bool { isExpired(invite) }
    private var canResend: Bool { invite.allowed_actions?.contains("resend") == true }
    private var replacesLiveLink: Bool { invite.isLink && !expired }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var howLong: String {
        let until = ["when": TimestampFormat.calendarDate(invite.expires_at, locale: appLocale)]
        if expired { return t("settingsMore.inviteExpiredOn", until) }
        return t(invite.isLink ? "settingsMore.linkWorksUntil" : "settingsMore.inviteWorksUntil", until)
    }

    var body: some View {
        if let sharing {
            ShareSheet(item: sharing) { _ in dismiss() }
        } else {
            details
        }
    }

    private var details: some View {
        SettingSheet(title: name, message: howLong) {
            RoleField(
                role: invite.role,
                enabled: !busy,
                roles: invite.isLink ? linkRoles : assignableRoles,
                onSelect: changeRole
            )
            if !expired {
                InviteNumbers(scope: scope, invite: invite, onChanged: onChanged)
                    .padding(.top, 20)
            }
            // #521: a note can't be changed once it is sent, so this is where its writer reads it again.
            if let note = invite.note, !note.isBlank {
                FieldLabel(t("settingsMore.inviteNoteLabel"))
                    .padding(.top, 20)
                Text(note)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
            }
            VStack(alignment: .leading, spacing: 8) {
                if canResend, replacesLiveLink { ReadOnlyLine(t("settingsMore.newLinkStops")) }
                WrappingRows(spacing: 8, lineSpacing: 8) { buttons }
            }
            .padding(.top, 20)
            InlineError(failure)
        }
    }

    @ViewBuilder
    private var buttons: some View {
        if canResend { resendButton }
        if !expired, !invite.isLink {
            Button(t("settingsMore.copyLink")) {
                copyToClipboard(inviteLink(invite.id))
                close(saying: "settingsMore.inviteLinkCopied")
            }
            .buttonStyle(.secondary)
            .disabled(busy)
        }
        // #722: no cancelling where the server will not take it.
        if invite.allowed_actions.allows("revoke") {
            Button(t("settingsMore.revoke")) { cancel() }
                .buttonStyle(.secondary(BrandColor.destructive))
                .disabled(busy)
        }
    }

    @ViewBuilder
    private var resendButton: some View {
        let button = Button(t(invite.isLink ? "settingsMore.shareNewLink" : "settingsMore.resendInvite")) { resend() }
            .disabled(busy)
        // Filled, it reads as "save", and pressing it stops a link that is already texted.
        if replacesLiveLink {
            button.buttonStyle(.secondary)
        } else {
            button.buttonStyle(.filled)
        }
    }

    private func changeRole(_ role: String) {
        guard role != invite.role else { return }
        change {
            try await scope.repo.changeInviteRole(scope.companyId, inviteId: invite.id, role: role)
        }
    }

    private func resend() {
        change {
            if let link = try await scope.repo.resendInvite(scope.companyId, inviteId: invite.id).link {
                sharing = inviteShareText(company: companyName, link: link, locale: appLocale)
            } else {
                close(saying: "settingsMore.inviteResent")
            }
        }
    }

    private func cancel() {
        change {
            try await scope.repo.revokeInvite(scope.companyId, inviteId: invite.id)
            close(saying: "settingsMore.inviteRevoked")
        }
    }

    private func close(saying key: String) {
        dismiss()
        scope.showMessage(t(key))
    }

    private func change(_ work: @MainActor @escaping () async throws -> Void) {
        Haptics.tap()
        busy = true
        failure = nil
        Task {
            do {
                try await work()
                onChanged()
            } catch {
                failure = error.userMessage
            }
            busy = false
        }
    }
}

/// The one way to add somebody: a link to text them, or an email.
@MainActor
struct InviteTeammate: View {
    let scope: SettingsScope
    let companyName: String
    let onChanged: @MainActor () -> Void

    @State private var isOpen = false
    /// Read before the sheet opens, so its rows are all there from the start.
    @State private var newcomer: [NumberAccessExplanation] = []

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(AppStrings.translate(appLocale, "settingsMore.inviteTeammate")) { isOpen = true }
            .buttonStyle(.filled)
            // Only once the sheet has closed: a full team takes this button away, and an open sheet with it.
            .sheet(isPresented: $isOpen, onDismiss: onChanged) {
                InviteForm(scope: scope, companyName: companyName, newcomer: newcomer)
            }
            .task {
                newcomer = (try? await scope.repo.newcomerNumbers(scope.companyId, role: MemberRole.member)) ?? newcomer
            }
    }
}

@MainActor
struct InviteForm: View {
    let scope: SettingsScope
    let companyName: String

    @State private var role = MemberRole.member
    @State private var prefersEmail: Bool
    @State private var name = ""
    @State private var email = ""
    @State private var note = ""
    @State private var isAddingNote = false
    /// The numbers and what a new member can do on them, as far as they are known.
    @State private var newcomer: [NumberAccessExplanation]
    @State private var chosenNumbers: [String: String] = [:]
    @State private var sending = false
    @State private var failure: String?
    @State private var isWhoMissing = false
    @State private var sharing: String?
    @FocusState private var isNoteFocused: Bool

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    init(
        scope: SettingsScope, companyName: String, newcomer: [NumberAccessExplanation], prefersEmail: Bool = false
    ) {
        self.scope = scope
        self.companyName = companyName
        _newcomer = State(initialValue: newcomer)
        _prefersEmail = State(initialValue: prefersEmail)
    }

    private var canBeLink: Bool { linkRoles.contains(role) }
    private var isEmail: Bool { prefersEmail || !canBeLink }
    /// One number is nothing to choose from. It can still be changed on the invite.
    private var hasNumbersToChoose: Bool { numberAccessIsChosen(role) && newcomer.count > 1 }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        if let sharing {
            ShareSheet(item: sharing) { _ in dismiss() }
        } else {
            form
        }
    }

    private var form: some View {
        SettingSheet(title: t("settingsMore.inviteTeammate")) {
            VStack(alignment: .leading, spacing: 16) {
                // Who first, in whichever way they are reached.
                who
                RoleField(role: role, enabled: !sending) { role = $0 }
                if hasNumbersToChoose { numbers }
                if isEmail { noteSection }
            }
            VStack(alignment: .leading, spacing: 8) { buttons }
                .padding(.top, 20)
            InlineError(failure)
        }
        .task(id: role) {
            // Without them the invite still goes, and its numbers can be chosen afterwards.
            guard numberAccessIsChosen(role) else { return }
            newcomer = (try? await scope.repo.newcomerNumbers(scope.companyId, role: role)) ?? newcomer
        }
        .interactiveDismissDisabled(sending || ![name, email, note].allSatisfy(\.isBlank))
    }

    @ViewBuilder
    private var buttons: some View {
        if !isEmail {
            ReadOnlyLine(t("settingsMore.linkRules"))
                .fixedSize(horizontal: false, vertical: true)
        }
        Button { send() } label: {
            Text(t(isEmail ? "settingsMore.sendInvite" : "settingsMore.shareInviteLink"))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.filled)
        .disabled(sending)
        if canBeLink {
            Button {
                failure = nil
                isWhoMissing = false
                prefersEmail.toggle()
            } label: {
                Text(t(isEmail ? "settingsMore.useLinkInstead" : "settingsMore.inviteByEmail"))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.secondary)
            .disabled(sending)
        }
    }

    private var who: some View {
        VStack(alignment: .leading, spacing: 4) {
            if isEmail { emailField } else { nameField }
            if isWhoMissing {
                InlineError(t(isEmail ? "settingsMore.enterTeammateEmail" : "settingsMore.inviteNameRequired"))
            }
        }
        .onChange(of: name + email) { isWhoMissing = false }
    }

    private var nameField: some View {
        TextField(
            t("settingsMore.inviteName"),
            text: Binding(get: { name }, set: { name = String($0.prefix(inviteNameMax)) }),
            prompt: Text(verbatim: "")
        )
        .textInputAutocapitalization(.words)
        .autocorrectionDisabled()
        .disabled(sending)
        .fieldBox(t("settingsMore.inviteName"))
    }

    private var emailField: some View {
        TextField(t("settingsMore.email"), text: $email, prompt: Text(verbatim: ""))
            .keyboardType(.emailAddress)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .disabled(sending)
            .fieldBox(t("settingsMore.email"))
    }

    private var numbers: some View {
        VStack(alignment: .leading, spacing: 0) {
            FieldLabel(t("settingsMore.numbersLink"))
            NumberLevels(numbers: newcomer.with(chosenNumbers), role: role, enabled: !sending) { numberId, level in
                chosenNumbers[numberId] = level
            }
        }
    }

    @ViewBuilder
    private var noteSection: some View {
        if isAddingNote {
            noteField
        } else {
            FoldButton(label: t("settingsMore.inviteAddNote"), isOpen: $isAddingNote)
                .controlSize(.small)
        }
    }

    private var noteField: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(
                t("settingsMore.inviteNoteLabel"),
                // Capped where the server caps it, so an over-long note is cut rather than refused.
                text: Binding(get: { note }, set: { note = truncatedInviteNote($0) }),
                prompt: Text(verbatim: ""),
                axis: .vertical
            )
            .lineLimit(2 ... 4)
            .focused($isNoteFocused)
            .disabled(sending)
            .fieldBox(t("settingsMore.inviteNoteLabel"))
            ReadOnlyLine(t("settingsMore.inviteNoteOneShot"))
        }
        .onAppear { isNoteFocused = true }
    }

    private func send() {
        let address = email.trimmingCharacters(in: .whitespaces)
        let called = name.trimmingCharacters(in: .whitespaces)
        isWhoMissing = isEmail ? !address.contains("@") || address.count < 3 : called.isEmpty
        if isWhoMissing { return }
        let written = isEmail ? note.trimmingCharacters(in: .whitespacesAndNewlines) : ""
        sending = true
        failure = nil
        Task {
            do {
                let invite = try await scope.repo.createInvite(
                    scope.companyId,
                    email: isEmail ? address : nil,
                    name: isEmail ? nil : called,
                    role: role,
                    note: written.isEmpty ? nil : written,
                    numbers: hasNumbersToChoose ? chosenNumbers : [:]
                )
                if let link = invite.link {
                    sharing = inviteShareText(company: companyName, link: link, locale: appLocale)
                } else {
                    dismiss()
                    let notEmailed = invite.email_sent == false
                    if notEmailed { copyToClipboard(inviteLink(invite.id)) }
                    let said = notEmailed ? "settingsMore.inviteEmailFailed" : "settingsMore.inviteSentTo"
                    scope.showMessage(t(said, ["email": address]))
                }
            } catch {
                failure = error.userMessage
            }
            sending = false
        }
    }
}

/// As long as the server lets a name be.
private let inviteNameMax = 80

// MARK: - The note's length

/// Mirrors the invite note's column check and the route's zod max: a couple of
/// sentences to a new teammate, not a policy document.
let inviteNoteMax = 500

/// The length the SERVER will measure, which is not the one `String.count` reports.
///
/// `count` is grapheme clusters: a flag or a family emoji is one. The route's
/// zod `.max(500)` counts UTF-16 code units and the column's `char_length`
/// counts code points, and a single cluster can be many of either. UTF-16 is never
/// fewer than either server measure, so a note that fits here fits there.
func inviteNoteLength(_ text: String) -> Int {
    text.utf16.count
}

/// As much of `text` as fits the cap, cut on whole characters so the cut cannot land
/// inside an emoji and leave half of it behind.
func truncatedInviteNote(_ text: String) -> String {
    guard inviteNoteLength(text) > inviteNoteMax else { return text }
    var kept = ""
    var length = 0
    for character in text {
        let next = length + String(character).utf16.count
        if next > inviteNoteMax { break }
        kept.append(character)
        length = next
    }
    return kept
}
