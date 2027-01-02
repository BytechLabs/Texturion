import SwiftUI

/**
 #476 — first-run guidance, on the client the crew actually uses.

 # Why the phone needed this more than the web did

 Plans allow 3 seats on Starter and 15 on Pro, so most people in this product
 are members rather than owners, and a member did not choose the tool — they
 were told to use it. That person is in a truck, not at a desk. The only client
 that had first-run guidance was the one serving the owner who had just walked
 a five-step wizard and picked the product deliberately.

 The copy is web's, verbatim; `packages/shared/src/first-run-copy.test.ts` reads
 all three client sources and fails when one drifts.

 *Applying: the Goal Gradient Effect — the bar is visible and neither list
 starts at zero for somebody who has already done something. Zen of Clarity —
 no card at all once there is nothing left to say.*
 */

// MARK: - Derivations (pure, mirrored by GettingStartedLogicTest.kt)

/// One row of the checklist.
struct StartedStep: Identifiable, Sendable, Equatable {
    let key: String
    let done: Bool
    let label: String
    var hint: String?

    var id: String { key }
}

/// Which of the two cards this person should see, or neither.
enum StartedAudience: Sendable {
    case setup
    case doingTheJob
    case none
}

/// Whether the workspace has paid, hand-ported from web's `hasPaid`.
///
/// NOT `subscription_status == active` alone, which is strictly narrower than
/// web and would hide the card from a past_due workspace that web shows it to —
/// the card would vanish at the exact moment somebody is most likely to be
/// confused about the state of their account.
func hasPaidStatus(_ status: String?) -> Bool {
    status == SubscriptionStatus.active
        || status == SubscriptionStatus.pastDue
        || status == SubscriptionStatus.unpaid
}

/// #315: capability sets, not ranks.
///
/// Web branches on `role === "owner" || role === "admin"` and everybody else
/// falls through to the member card. That leaves `read_only` reading a
/// checklist whose three items — reply, note, mark done — are all things the
/// role provably cannot do. So the member card asks for the axis its items
/// actually need, and a read-only observer sees no card rather than a list of
/// instructions they cannot follow.
func startedAudience(_ role: String?) -> StartedAudience {
    if MemberRole.has(role, Capability.settingsManage) { return .setup }
    if MemberRole.has(role, Capability.conversationsSend) { return .doingTheJob }
    return .none
}

/// Active members, the API's own filter (`deactivated_at IS NULL`).
func countActiveStartedMembers(_ members: [Member]) -> Int {
    members.filter { $0.deactivated_at == nil }.count
}

/// The setup list, for whoever can actually do the setup.
///
/// `signup` is credited done on purpose: this list only renders after payment,
/// so the reader picked a plan and paid before ever seeing it. A setup list
/// that starts at zero for somebody who has already done something reads as
/// "none of that counted".
/// #228: `locale` is last and defaulted, so `GettingStartedLogicTests` — which
/// reads these hints in English — keeps calling this unchanged.
func ownerSteps(
    numbers: [PhoneNumberSummary],
    hasConversation: Bool,
    hasReplied: Bool,
    activeMemberCount: Int,
    locale: String? = nil
) -> [StartedStep] {
    let numberDone = numbers.contains { $0.status == NumberStatus.active }
    let numberStalled =
        !numberDone && numbers.contains { $0.status == NumberStatus.provisionFailed }

    let numberHint: String? = {
        if numberDone { return nil }
        // Don't promise "under a minute" once a purchase has actually stalled:
        // the honest delayed line matches the app-wide status banner.
        if numberStalled {
            return AppStrings.translate(locale, "inbox.startedOwnerNumberStalledHint")
        }
        return AppStrings.translate(locale, "inbox.startedOwnerNumberHint")
    }()

    return [
        StartedStep(
            key: "signup",
            done: true,
            label: AppStrings.translate(locale, "inbox.startedOwnerSignupLabel"),
            hint: nil
        ),
        StartedStep(
            key: "number",
            done: numberDone,
            label: AppStrings.translate(locale, "inbox.startedOwnerNumberLabel"),
            hint: numberHint
        ),
        StartedStep(
            key: "inbound",
            done: hasConversation,
            label: AppStrings.translate(locale, "inbox.startedOwnerInboundLabel"),
            hint: hasConversation
                ? nil
                : AppStrings.translate(locale, "inbox.startedOwnerInboundHint")
        ),
        StartedStep(
            key: "reply",
            done: hasReplied,
            label: AppStrings.translate(locale, "inbox.startedOwnerReplyLabel"),
            hint: hasReplied
                ? nil
                : AppStrings.translate(locale, "inbox.startedOwnerReplyHint")
        ),
        StartedStep(
            key: "teammate",
            done: activeMemberCount > 1,
            label: AppStrings.translate(locale, "inbox.startedOwnerTeammateLabel"),
            hint: nil
        ),
    ]
}

/// What changes about a crew member's day, derived from what they have done.
///
/// NOTHING ABOUT SETUP. The workspace already works, they were invited into a
/// running one. The one genuinely dangerous thing to get wrong is the note: a
/// note is not a text, and learning that by accident means a customer received
/// something meant for a colleague.
/// *Applying: Chunking — three things, which is what a person holds.*
func memberSteps(_ firsts: MemberFirsts, _ locale: String? = nil) -> [StartedStep] {
    [
        StartedStep(
            key: "reply",
            done: firsts.replied,
            label: AppStrings.translate(locale, "inbox.startedMemberReplyLabel"),
            hint: firsts.replied
                ? nil
                : AppStrings.translate(locale, "inbox.startedMemberReplyHint")
        ),
        StartedStep(
            key: "note",
            done: firsts.noted,
            label: AppStrings.translate(locale, "inbox.startedMemberNoteLabel"),
            hint: firsts.noted
                ? nil
                : AppStrings.translate(locale, "inbox.startedMemberNoteHint")
        ),
        StartedStep(
            key: "done",
            done: firsts.marked_done,
            label: AppStrings.translate(locale, "inbox.startedMemberDoneLabel"),
            hint: firsts.marked_done
                ? nil
                : AppStrings.translate(locale, "inbox.startedMemberDoneHint")
        ),
    ]
}

/// A finished list has nothing left to say, so it stops saying it.
func stepsComplete(_ steps: [StartedStep]) -> Bool {
    !steps.isEmpty && steps.allSatisfy { $0.done }
}

// MARK: - Dismissal

/// Dismissal is per company AND per card kind: dismissing one must not hide the
/// other, exactly as on web. `UserDefaults` is injectable so the store is
/// testable — the pattern `ComposerDrafts` established.
@MainActor
struct StartedDismissals {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func key(_ companyId: String, _ kind: StartedAudience) -> String {
        kind == .setup
            ? "loonext.getting-started-dismissed:\(companyId)"
            : "loonext.member-started-dismissed:\(companyId)"
    }

    func isDismissed(_ companyId: String, _ kind: StartedAudience) -> Bool {
        defaults.bool(forKey: key(companyId, kind))
    }

    func dismiss(_ companyId: String, _ kind: StartedAudience) {
        defaults.set(true, forKey: key(companyId, kind))
    }

    private func lastKey(_ kind: StartedAudience, _ companyId: String, _ me: Me) -> String {
        "loonext.getting-started-last:\(kind):\(companyId):\(me.user_id)"
    }

    /// Keeps what was done, for `remembered`.
    func keep(_ steps: [StartedStep], _ kind: StartedAudience, companyId: String, me: Me) {
        defaults.set(steps.filter(\.done).map(\.key), forKey: lastKey(kind, companyId, me))
    }

    /// The list as it was last read, so the card stands there from the start. Coming in after the
    /// conversations, it pushed them down under somebody's thumb.
    func remembered(_ kind: StartedAudience, companyId: String, me: Me, locale: String?) -> [StartedStep] {
        guard let done = defaults.stringArray(forKey: lastKey(kind, companyId, me)) else { return [] }
        switch kind {
        case .none:
            return []
        case .doingTheJob:
            return memberSteps(
                MemberFirsts(replied: done.contains("reply"), noted: done.contains("note"), marked_done: done.contains("done"), oriented: true),
                locale
            )
        case .setup:
            guard let company = me.company, hasPaidStatus(company.subscription_status) else { return [] }
            return ownerSteps(
                numbers: company.numbers,
                hasConversation: done.contains("inbound"),
                hasReplied: done.contains("reply"),
                activeMemberCount: done.contains("teammate") ? 2 : 1,
                locale: locale
            )
        }
    }
}

// MARK: - The card

@MainActor
struct GettingStartedCard: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    /// Where a step about answering a customer leads. Nil while nobody has written.
    let latestConversationId: String?
    let onOpenConversation: @MainActor (_ conversationId: String) -> Void

    @State private var steps: [StartedStep] = []
    @State private var dismissed = false
    @State var isOpen = false

    @Environment(\.appLocale) private var appLocale

    private var audience: StartedAudience {
        startedAudience(me.memberships.first { $0.company_id == companyId }?.role)
    }

    /// #228: `packages/shared/src/first-run-copy.test.ts` reads
    /// `Core/I18n/InboxStrings.swift` for iOS now — as it already did for
    /// Android — so the two titles and every step label and hint below are
    /// still held word for word against web, and a French reader gets French.
    ///
    /// Two literal `translate` calls rather than a ternary inside one, because
    /// `check-ios-catalogue-keys` reads the literal argument and a key chosen at
    /// runtime is invisible to it.
    private var title: String {
        audience == .setup
            ? AppStrings.translate(appLocale, "inbox.startedOwnerTitle")
            : AppStrings.translate(appLocale, "inbox.startedMemberTitle")
    }

    var body: some View {
        // A VStack rather than a Group so the container is in the hierarchy
        // even with nothing to show — the fetch below hangs off it, and a
        // modifier on a view that resolved to EmptyView is not reliably run.
        VStack(spacing: 0) {
            if !dismissed, let next = steps.first(where: { !$0.done }) {
                PaperCard {
                    VStack(alignment: .leading, spacing: 0) {
                        if let last = lastStep(next) { invitation(next, open: last) } else { header(next) }
                        if isOpen {
                            ForEach(steps) { step in
                                row(step, hint: step == next ? step.hint : nil)
                            }
                        }
                    }
                    .padding(.horizontal, 15)
                    .padding(.vertical, isOpen ? 6 : 2)
                }
                .padding(.top, 6)
                .padding(.bottom, 10)
            }
        }
        .onAppear {
            dismissed = StartedDismissals().isDismissed(companyId, audience)
            steps = remembered
        }
        .task(id: "\(companyId)|\(me.company?.subscription_status ?? "")") {
            // Another workspace's answers never stand in while this one's are read.
            dismissed = StartedDismissals().isDismissed(companyId, audience)
            steps = remembered
            if dismissed || stepsComplete(steps) { return }
            guard let loaded = await loadSteps() else { return }
            steps = loaded
            if !loaded.isEmpty { StartedDismissals().keep(loaded, audience, companyId: companyId, me: me) }
        }
    }

    private var remembered: [StartedStep] {
        StartedDismissals().remembered(audience, companyId: companyId, me: me, locale: appLocale)
    }

    private func header(_ next: StartedStep) -> some View {
        HStack(spacing: 4) {
            ItemRow(
                title: isOpen
                    ? title
                    : AppStrings.translate(appLocale, "inbox.startedNext", ["step": next.label]),
                isExpanded: isOpen
            ) { isOpen.toggle() }
            if isOpen { putAway }
        }
    }

    /// Only inviting somebody is left. Whoever works alone has nobody to invite, so the line
    /// leads there and can be put away at once.
    private func lastStep(_ next: StartedStep) -> (@MainActor () -> Void)? {
        next.hint == nil && steps.filter { !$0.done }.count == 1 ? action(next) : nil
    }

    private func invitation(_ step: StartedStep, open: @escaping @MainActor () -> Void) -> some View {
        HStack(spacing: 4) {
            Button(action: open) {
                HStack(spacing: 4) {
                    Text(step.label)
                        .font(.golos(15, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                        .multilineTextAlignment(.leading)
                    Image(systemName: "chevron.right")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .foregroundStyle(BrandColor.muted600)
                        .accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            putAway
        }
    }

    private var putAway: some View {
        Button {
            StartedDismissals().dismiss(companyId, audience)
            dismissed = true
        } label: {
            Image(systemName: "xmark")
                .font(.scaled(IconSize.small, weight: .medium, inside: 44))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: 44)
        }
        .buttonStyle(.plain)
        .padding(.trailing, -12)
        .accessibilityLabel(
            AppStrings.translate(appLocale, "inbox.startedDismissAria", ["title": title.lowercased()])
        )
    }

    private func row(_ step: StartedStep, hint: String?) -> some View {
        let done = AppStrings.translate(
            appLocale, step.done ? "inbox.startedStepDone" : "inbox.startedStepNotDone"
        )
        return ItemRow(
            title: step.label,
            detail: hint.map { TimedText(visible: $0, spoken: $0) },
            detailLines: 6,
            onOpen: step.done ? nil : action(step),
            leading: {
                Image(systemName: step.done ? "checkmark.circle.fill" : "circle")
                    .font(.scaled(IconSize.standard, weight: .regular))
                    .foregroundStyle(step.done ? BrandColor.olive : BrandColor.muted300)
            },
            sign: { EmptyView() }
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel(step.label + done + (hint.map { ". \($0)" } ?? ""))
    }

    /// Where an unfinished step is done, or nil where there is nothing to open.
    private func action(_ step: StartedStep) -> (@MainActor () -> Void)? {
        switch step.key {
        case "teammate":
            return { AppRouter.shared.openSettingsSection = .team }
        case "reply", "note", "done":
            guard let latestConversationId else { return nil }
            return { onOpenConversation(latestConversationId) }
        default:
            return nil
        }
    }

    /// Returns an empty list for every "say nothing" case — not this audience,
    /// not paid yet, company not hydrated — and nil for any failure at all. A checklist
    /// nobody asked for must never become an error somebody has to dismiss.
    private func loadSteps() async -> [StartedStep]? {
        do {
            switch audience {
            case .none:
                return []
            case .doingTheJob:
                return memberSteps(
                    try await graph.meApi.firsts(companyId: companyId),
                    appLocale
                )
            case .setup:
                // G7 step 7 is the POST-payment first inbox visit. Before that,
                // "Get your business number, it's on its way" would be a lie.
                // `me.company` is nil until the hydrated /me lands, which reads
                // as "nothing to say yet" rather than as an unpaid workspace.
                guard let company = me.company,
                      hasPaidStatus(company.subscription_status)
                else { return [] }
                let repo = MessagingRepository(api: graph.api)
                // Unfiltered page 1: the controller's rows are scoped to the
                // active tab and chips, so deriving "any conversation exists"
                // from them would flip false on the Closed tab or any filter.
                async let conversations = graph.inboxApi.conversations(
                    companyId: companyId,
                    limit: 1
                )
                async let usage = repo.usage(companyId: companyId)
                async let members = repo.members(companyId: companyId)
                // The count starts again each month, and their own first reply stays sent.
                var hasReplied = try await usage.used_segments > 0
                if !hasReplied { hasReplied = try await graph.meApi.firsts(companyId: companyId).replied }
                return ownerSteps(
                    numbers: company.numbers,
                    hasConversation: !(try await conversations.data.isEmpty),
                    hasReplied: hasReplied,
                    activeMemberCount: countActiveStartedMembers(try await members.data),
                    locale: appLocale
                )
            }
        } catch {
            return nil
        }
    }
}
