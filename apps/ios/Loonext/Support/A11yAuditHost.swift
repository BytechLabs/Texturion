#if DEBUG
import SwiftUI

/// The screens `LoonextUITests` opens with `-a11yAuditSurface <name>`: the real
/// views on fixture data, so the audit needs no account or network. Debug only.
enum A11yAuditSurface: String, CaseIterable {
    case login
    case signUp
    case forgot
    case emailCode
    case newPassword
    case inbox
    case thread
    case threadActionCards
    case calls
    case tasks
    case contacts
    case inCall
    case dialer
    case settings
    case settingsSearch
    case account
    case trash
    /// #740: a contact with a long history on the redesigned contact page.
    case contactDetail
    /// #744: the Calendar settings card with both ways to connect.
    case calendarSettings
    /// #746: team settings, with the shared role control.
    case team
    /// #746: the on-call picker, which lives in Hours rather than Team.
    case onCall
    case planner
    /// A task with nothing set, a booked one, one with everything set, and one on a number
    /// this person can't see.
    case taskDetail
    case taskDetailBooked
    case taskDetailFull
    case taskDetailHidden
    case newTask
    case newTaskTyped
    case newTaskFromText
    /// #749: the Calling settings, with after-hours calls on voicemail and the note
    /// saying who chose it.
    case callingSettings

    /// The surface this launch asked for, if any.
    static var requested: A11yAuditSurface? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let flag = arguments.firstIndex(of: "-a11yAuditSurface"),
              arguments.indices.contains(flag + 1)
        else { return nil }
        return A11yAuditSurface(rawValue: arguments[flag + 1])
    }
}

@MainActor
struct A11yAuditHost: View {
    let surface: A11yAuditSurface

    @State private var graph = AppGraph()

    var body: some View {
        let locale = UiLocaleStore.shared.resolved
        content
            .environment(\.appLocale, locale)
            .environment(\.locale, UiLocale.platformLocale(locale))
            .appFont()
            .tint(BrandColor.olive)
            .background(BrandColor.canvas.ignoresSafeArea())
    }

    @ViewBuilder
    private var content: some View {
        switch surface {
        case .login:
            AuthFlow(authManager: graph.authManager)
        case .signUp:
            AuthFlow(authManager: graph.authManager, startingAt: .signUp)
        case .forgot:
            AuthFlow(authManager: graph.authManager, startingAt: .forgot)
        case .emailCode:
            AuthFlow(authManager: graph.authManager, startingAt: .code(.signUp), email: "jo@example.test")
        case .newPassword:
            NewPasswordView(graph: graph, onDone: {}, onSignOut: {})
        case .inbox:
            inboxRowsFixture()
        case .thread:
            VStack(spacing: 0) {
                threadTimelineFixture()
                composerFixture()
            }
        case .threadActionCards:
            threadActionCardsFixture()
        case .calls:
            callLogFixture()
        case .tasks:
            A11yTasksSurface()
        case .contacts:
            contactsListFixture()
        case .inCall:
            ScrollView { inCallControlsFixture() }
        case .dialer:
            dialerFixture()
        case .settings:
            settingsIndexFixture()
        case .settingsSearch:
            settingsSearchFixture()
        case .account:
            accountSheetFixture()
        case .trash:
            trashListFixture()
        case .planner:
            A11yPlannerSurface()
        case .taskDetail:
            A11yTaskSurface(taskId: A11yFixtureData.plainTask)
        case .taskDetailBooked:
            A11yTaskSurface(taskId: A11yFixtureData.bookedTask)
        case .taskDetailFull:
            A11yTaskSurface(taskId: A11yFixtureData.fullTask)
        case .taskDetailHidden:
            A11yTaskSurface(taskId: A11yFixtureData.hiddenTask)
        case .newTask:
            A11yNewTaskSurface(source: NewTaskContext())
        case .newTaskTyped:
            A11yNewTaskSurface(source: NewTaskContext(title: A11yFixtureData.typedTitle))
        case .newTaskFromText:
            A11yNewTaskSurface(source: A11yFixtureData.textSource())
        case .contactDetail:
            A11yContactSurface()
        case .calendarSettings:
            A11ySettingsSurface(kind: .calendar)
        case .team:
            A11ySettingsSurface(kind: .team)
        case .onCall:
            A11ySettingsSurface(kind: .onCall)
        case .callingSettings:
            A11ySettingsSurface(kind: .calling)
        }
    }

    private func threadActionCardsFixture() -> some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            ThreadActionCards {
                ScheduledStrip(
                    rows: (0..<24).map { index in
                        ScheduledMessage(
                            id: "queued-\(index)",
                            conversation_id: "thread",
                            body: "Queued \(index)",
                            send_at: "2027-01-15T16:00:00Z",
                            clock_timezone: "America/Toronto",
                            status: "pending"
                        )
                    },
                    clock: nil,
                    onUpdate: { _, _, _, _ in .failed },
                    onCancel: { _ in }
                )
            }
            composerFixture()
        }
    }
}
#endif
