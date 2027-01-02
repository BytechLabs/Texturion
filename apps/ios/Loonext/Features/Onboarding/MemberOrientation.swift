import SwiftUI

/// The one screen somebody new to a crew sees, once: what whoever added them
/// wrote, three things that differ from texting off their own phone, and the
/// offer to turn on notifications (D208). The website and Android show the same.

// MARK: - The decision

/**
 Show the joining orientation?

 Hand-ported from packages/shared/src/member-orientation.ts and covered by the
 same vectors. `oriented` is the server's answer for THIS membership, so a skip
 on a phone is a skip on the laptop too; nil means the read has not landed, and
 flashing it at somebody who has been here for months is worse than the wait.

 The audience is the one #405 already drew for the first-run checklist: somebody
 who answers customers and does not run the workspace. Deliberately not a
 read-only observer or a bookkeeper, because it is about answering customers.
 */
func shouldShowOrientation(_ role: String?, _ oriented: Bool?) -> Bool {
    guard oriented == false, let role else { return false }
    if MemberRole.has(role, Capability.settingsManage) { return false }
    return MemberRole.has(role, Capability.conversationsSend)
}

// MARK: - The joining note (#521)

/**
 The note to show, or nil when there is nothing to show.

 `{ note: null, from: null }` is the ORDINARY answer from the route: every
 membership predating the field, every owner who made their own workspace, every
 invite sent without a note. So nil is not an empty state to fill.

 The server already normalises blank to null. The trim here is for the note that
 is somehow whitespace anyway, because a quotation mark around three spaces is
 worse than no quotation at all.
 */
func joiningNoteText(_ answer: JoiningNote?) -> String? {
    guard
        let text = answer?.note?.trimmingCharacters(in: .whitespacesAndNewlines),
        !text.isEmpty
    else { return nil }
    return text
}

/**
 Whose words these are.

 Word for word what the invite email says above the same note, so the sentence a
 new teammate read in their mail is signed the same way when it meets them
 again here.

 `from` can be null while the note is not, and the fallback still names a person
 rather than the workspace: somebody wrote this, and "Your workspace says" would
 turn a colleague's sentence into product copy.

 #228: `locale` defaults to English rather than being required, because the only
 caller that cannot supply one is a unit test asserting the RULE — which name
 goes where, and what an unnamed note reads as — rather than the words. Same
 shape as the Kotlin twin, for the same reason.
 */
func joiningNoteAttribution(
    _ from: String?,
    locale: String = MessageLocale.en
) -> String {
    guard let from, !from.isBlank else {
        return AppStrings.translate(locale, "shell.orientationTheySaid")
    }
    return AppStrings.translate(locale, "shell.orientationSays", ["name": from])
}

// MARK: - The sheet

/// `onFinished` is called however it closes. A swipe down leaves the notification
/// question open for the next launch; "Not now" doesn't.
struct MemberOrientationSheet: View {
    let workspace: String
    /// Read before this opens, so the note doesn't push the words down.
    let joining: JoiningNote?
    let ask: NotificationAsk
    let onFinished: () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(spacing: 20) {
            // A note can be 500 characters, and the buttons have to stay in reach.
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text(AppStrings.translate(appLocale, "shell.orientationTitle", ["workspace": workspace]))
                        .font(.display(24))
                        .foregroundStyle(BrandColor.ink)
                        .accessibilityAddTraits(.isHeader)
                    if let note = joiningNoteText(joining) {
                        JoiningNoteQuote(note: note, from: joining?.from)
                    }
                    VStack(alignment: .leading, spacing: 14) {
                        fact("tray", "shell.orientationInbox")
                        fact("phone", "shell.orientationNumber")
                        fact("note.text", "shell.orientationNotes")
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            ButtonsAtEnds {
                if ask.askable {
                    Button(AppStrings.translate(appLocale, "shell.notificationsNotNow")) {
                        ask.decline()
                        onFinished()
                    }
                    .buttonStyle(.secondary)
                }
            } main: {
                Button(
                    AppStrings.translate(
                        appLocale,
                        ask.askable ? "shell.notificationsTurnOn" : "shell.orientationStartWorking"
                    )
                ) {
                    Task {
                        await ask.request()
                        onFinished()
                    }
                }
                .buttonStyle(.filled)
            }
        }
        .padding(24)
        // A note makes it taller than half the screen.
        .presentationDetents([joiningNoteText(joining) == nil ? PresentationDetent.medium : .fraction(0.65), .large])
    }

    private func fact(_ icon: String, _ key: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: icon)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 22)
                .accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, key))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct JoiningNoteQuote: View {
    let note: String
    let from: String?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(joiningNoteAttribution(from, locale: appLocale))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
            Text(AppStrings.translate(appLocale, "trash.quoted", ["text": note]))
                .foregroundStyle(BrandColor.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        // Read as one sentence, the name and then the words.
        .accessibilityElement(children: .combine)
    }
}
