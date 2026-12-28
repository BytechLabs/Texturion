import SwiftUI
import UIKit

/// Shared settings primitives (#163): hairline-bordered cards (never shadows),
/// calm status pills, the confirm sheet, and the external-browser opener the
/// billing surfaces require (App Store rules: hosted Stripe pages open in the
/// REAL browser via UIApplication.open, never a webview or SFSafariViewController).

// MARK: - Card

/// #719: the setting a search result opened this section for. A card whose
/// `anchor` is this id scrolls into view and flashes once; every other card
/// ignores it, and an id no card carries simply opens the section.
private struct SettingsAnchorKey: EnvironmentKey {
    static let defaultValue: String? = nil
}

/// Scrolls the open section to a card. The card asks once it is on the page, since a card that
/// loads its own rows arrives after the section does.
private struct ScrollToSettingKey: EnvironmentKey {
    static let defaultValue: @MainActor @Sendable (String) -> Void = { _ in }
}

/// What in a card would be lost by shutting it.
@MainActor
private final class CardHolds: ObservableObject {
    @Published var holders: Set<UUID> = []
}

private struct CardHoldsKey: EnvironmentKey {
    static let defaultValue: CardHolds? = nil
}

private struct KeepsCardOpen: ViewModifier {
    let isNeeded: Bool

    @State private var id = UUID()
    @Environment(\.cardHolds) private var holds

    func body(content: Content) -> some View {
        content
            .onChange(of: isNeeded, initial: true) { _, isNeeded in
                if isNeeded { holds?.holders.insert(id) } else { holds?.holders.remove(id) }
            }
            .onDisappear { holds?.holders.remove(id) }
    }
}

extension View {
    /// Keeps the settings card around it open, while shutting it would lose something.
    func keepsCardOpen(when isNeeded: Bool) -> some View {
        modifier(KeepsCardOpen(isNeeded: isNeeded))
    }
}

extension EnvironmentValues {
    fileprivate var cardHolds: CardHolds? {
        get { self[CardHoldsKey.self] }
        set { self[CardHoldsKey.self] = newValue }
    }

    var settingsAnchor: String? {
        get { self[SettingsAnchorKey.self] }
        set { self[SettingsAnchorKey.self] = newValue }
    }

    var scrollToSetting: @MainActor @Sendable (String) -> Void {
        get { self[ScrollToSettingKey.self] }
        set { self[ScrollToSettingKey.self] = newValue }
    }
}

/// Names a card for the section's scroll view, only when it has an anchor: an
/// id derived from a title that changes would reset the card's state.
private struct SettingsAnchorId: ViewModifier {
    let anchor: String?

    func body(content: Content) -> some View {
        if let anchor {
            content.id(anchor)
        } else {
            content
        }
    }
}

/// Scrolls to the setting a search result named, then tints it for a moment.
private struct AnchorHighlight: ViewModifier {
    let anchor: String?
    let resting: Color
    let cornerRadius: CGFloat

    @Environment(\.settingsAnchor) private var target
    @Environment(\.scrollToSetting) private var scrollToSetting
    @State private var isOn = false

    private var isTarget: Bool { anchor != nil && anchor == target }

    func body(content: Content) -> some View {
        content
            .background(
                isOn ? BrandColor.lime.opacity(0.3) : resting,
                in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
            )
            .animation(.easeInOut(duration: 0.4), value: isOn)
            .task(id: isTarget) {
                guard isTarget, let anchor else { return }
                // A beat for the section to lay out before it can scroll here.
                try? await Task.sleep(for: .milliseconds(300))
                scrollToSetting(anchor)
                try? await Task.sleep(for: .milliseconds(150))
                isOn = true
                try? await Task.sleep(for: .milliseconds(1800))
                isOn = false
            }
    }
}

/// A switch beside a card's title, for a card that is about one thing being on or off.
struct CardSwitch {
    let isOn: Bool
    var enabled = true
    let onChange: @MainActor (Bool) -> Void
}

/// Keeps its distance from what is above it, unless there is nothing in it.
private struct SpaceAboveUnlessEmpty: Layout {
    let space: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        guard let size, size.height > 0 else { return .zero }
        return CGSize(width: size.width, height: size.height + space)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: CGPoint(x: bounds.minX, y: bounds.minY + space),
            proposal: ProposedViewSize(width: bounds.width, height: nil)
        )
    }
}

struct SettingsCard<Content: View>: View {
    /// Left out by rows, which name themselves, and where the page's own title says it.
    let title: String?
    /// #719: this card's id in the settings index (see SettingsSearch.swift).
    var anchor: String?
    var description: String?
    var phoneNumber: String?
    var toggle: CardSwitch?
    /// What the card is set to now. With it the card starts shut and shows only this line. Leave it
    /// out while something in the card is unsaved, and the card can't be shut over it.
    var summary: String?
    /// What needs somebody, shown whether the card is open or not.
    var notice: AnyView?
    @ViewBuilder let content: () -> Content

    /// Whether it was opened or shut here. A search opens it until then.
    @State private var isOpened: Bool?
    @StateObject private var holds = CardHolds()
    @Environment(\.settingsAnchor) private var settingsAnchor
    @Environment(\.appLocale) private var appLocale

    init(
        title: String? = nil,
        anchor: String? = nil,
        description: String? = nil,
        phoneNumber: String? = nil,
        toggle: CardSwitch? = nil,
        summary: String? = nil,
        notice: AnyView? = nil,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.title = title
        self.anchor = anchor
        self.description = description
        self.phoneNumber = phoneNumber
        self.toggle = toggle
        self.summary = summary
        self.notice = notice
        self.content = content
    }

    /// Shut until its title is pressed, its switch is turned on, or a search leads to it.
    private var isOpen: Bool { isOpened ?? (anchor != nil && anchor == settingsAnchor) }
    private var canFold: Bool { summary != nil && holds.holders.isEmpty }
    private var isFolded: Bool { canFold && !isOpen }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if canFold {
                HStack(spacing: 12) {
                    fold
                    if let toggle {
                        Toggle(title ?? "", isOn: isOn(toggle))
                            .labelsHidden()
                            .tint(BrandColor.accentMark)
                            .disabled(!toggle.enabled)
                    }
                }
            } else if let toggle {
                Toggle(isOn: isOn(toggle)) { header }
                    .tint(BrandColor.accentMark)
                    .disabled(!toggle.enabled)
            } else {
                header
            }
            if let notice {
                SpaceAboveUnlessEmpty(space: 12) { VStack(alignment: .leading, spacing: 0) { notice } }
            }
            if !isFolded {
                SpaceAboveUnlessEmpty(space: title == nil && description == nil ? 0 : 12) {
                    VStack(alignment: .leading, spacing: 0) { content() }
                        .environment(\.cardHolds, holds)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, title == nil ? 6 : 16)
        .modifier(AnchorHighlight(anchor: anchor, resting: BrandColor.paper, cornerRadius: 22))
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        // The section's scroll view looks cards up by this id.
        .modifier(SettingsAnchorId(anchor: anchor))
    }

    private func isOn(_ toggle: CardSwitch) -> Binding<Bool> {
        Binding(
            get: { toggle.isOn },
            set: { next in
                // Turned on, it shows what goes out from now on.
                isOpened = next
                toggle.onChange(next)
            }
        )
    }

    private static var reach: CGFloat { 16 }

    /// Opens and shuts the card. It reaches to the card's edges, so only the switch switches.
    private var fold: some View {
        Button { isOpened = !isOpen } label: { foldLabel }
        .buttonStyle(.plain)
        .accessibilityHint(isFolded ? AppStrings.translate(appLocale, "common.open") : "")
        .padding([.leading, .vertical], -Self.reach)
    }

    private var foldLabel: some View {
        HStack(spacing: 12) {
            header.frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.down")
                .font(.scaled(IconSize.small))
                .foregroundStyle(BrandColor.muted500)
                .rotationEffect(.degrees(isOpen ? 180 : 0))
                .accessibilityHidden(true)
        }
        .padding([.leading, .vertical], Self.reach)
        .contentShape(Rectangle())
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let title {
                CopyablePhoneNumber(number: phoneNumber, label: title)
                    .font(.golos(15, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
            }
            if isFolded, let summary {
                Text(summary)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted600)
                    .lineLimit(1)
            } else if let description {
                Text(description)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
            }
        }
    }
}

/// What needs somebody on this settings screen now: the triangle, one line and what to press.
struct AttentionNotice<Buttons: View>: View {
    let text: String
    let hasButtons: Bool
    @ViewBuilder let buttons: () -> Buttons

    init(_ text: String, hasButtons: Bool, @ViewBuilder buttons: @escaping () -> Buttons) {
        self.text = text
        self.hasButtons = hasButtons
        self.buttons = buttons
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: "exclamationmark.triangle")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.overdueAmber)
                    .accessibilityHidden(true)
                Text(text)
                    .font(.golos(15))
                    .foregroundStyle(BrandColor.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if hasButtons {
                WrappingRows(spacing: 8) { buttons() }
                    .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(BrandColor.amberBg, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
    }
}

/// A setting inside a card that search opens on its own, for a card that holds several.
struct SettingsRowAnchor<Content: View>: View {
    let anchor: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) { content() }
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(AnchorHighlight(anchor: anchor, resting: .clear, cornerRadius: 8))
            .id(anchor)
    }
}

/// A setting by name with its hint under it and its control on the right, or below when
/// the two don't fit side by side.
struct SettingRow<Control: View>: View {
    let label: String
    let hint: String?
    @ViewBuilder let control: () -> Control

    /// A hint squeezed narrower than this is harder to read than a control on its own line.
    @ScaledMetric(relativeTo: .body) private var narrowestHint: CGFloat = 150

    init(label: String, hint: String? = nil, @ViewBuilder control: @escaping () -> Control) {
        self.label = label
        self.hint = hint
        self.control = control
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                words
                control().fixedSize()
            }
            VStack(alignment: .leading, spacing: 8) {
                words
                control()
            }
        }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            if let hint {
                ReadOnlyLine(hint)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(idealWidth: narrowestHint, maxWidth: .infinity, alignment: .leading)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

extension SettingRow where Control == EmptyView {
    init(label: String, hint: String? = nil) {
        self.init(label: label, hint: hint) { EmptyView() }
    }
}

/// Honest read-only line for members ("Only owners and admins can…").
struct ReadOnlyLine: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(BrandColor.muted600)
    }
}

/// Calm one-sentence inline error under a form control.
struct InlineError: View {
    let message: String?

    init(_ message: String?) {
        self.message = message
    }

    var body: some View {
        if let message {
            Text(message)
                .font(.golos(12))
                .foregroundStyle(BrandColor.destructive)
                .padding(.top, 6)
        }
    }
}

// MARK: - Toggle row

struct LabeledToggleRow: View {
    let label: String
    var supporting: String?
    let isOn: Bool
    var enabled: Bool = true
    let onChange: @MainActor (Bool) -> Void

    var body: some View {
        Toggle(isOn: Binding(get: { isOn }, set: { onChange($0) })) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label)
                    .font(.golos(13.5, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                if let supporting {
                    Text(supporting)
                        .font(.golos(11.5))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
        }
        .tint(BrandColor.accentMark)
        .disabled(!enabled)
        .padding(.vertical, 4)
    }
}

// MARK: - Status pill

enum PillTone {
    case positive
    case warn
    case bad
    case neutral
}

/// Flat status pill: tinted background, no elevation (hairline system).
struct StatusPill: View {
    let label: String
    let tone: PillTone
    var systemImage: String?

    private var background: Color {
        switch tone {
        case .positive: BrandColor.limeChip
        case .warn: BrandColor.amberBg
        case .bad: BrandColor.destructiveContainer
        case .neutral: BrandColor.inset
        }
    }

    private var foreground: Color {
        switch tone {
        case .positive: BrandColor.onLimeChip
        case .warn: BrandColor.overdueAmber
        case .bad: BrandColor.destructive
        case .neutral: BrandColor.muted600
        }
    }

    var body: some View {
        HStack(spacing: 4) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.scaled(IconSize.small, weight: .bold))
                    .accessibilityHidden(true)
            }
            Text(label)
                .font(.golos(10, weight: .bold))
                .lineLimit(1)
        }
        .foregroundStyle(foreground)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(background, in: Capsule())
    }
}

/// On whatever waits for somebody here to do something.
struct ActionNeededPill: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        StatusPill(
            label: AppStrings.translate(appLocale, "settingsMore.statusActionNeeded"),
            tone: .warn,
            systemImage: "exclamationmark.triangle"
        )
    }
}

// MARK: - Message bubble preview

/// A quiet message-bubble preview: exactly what the customer receives.
struct PreviewBubble: View {
    var label: String?
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let label { SectionLabel(label) }
            Text(text)
                .font(.golos(13))
                .foregroundStyle(BrandColor.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(BrandColor.inset, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .padding(.top, 10)
    }
}

/// A box for a message with {tokens} in it. `text` is the message as it is stored, and `words`
/// is what the box shows for each token. `label` is for VoiceOver: the card already says which
/// message this is.
struct MessageBox: View {
    let label: String
    @Binding var text: String
    let words: [String: String]
    var prompt = ""
    let enabled: Bool

    var body: some View {
        TextField(
            label,
            text: Binding(
                get: { MergeFields.messageInBox(text, words: words) },
                set: { text = MergeFields.messageFromBox($0, before: text, words: words) }
            ),
            prompt: Text(MergeFields.messageInBox(prompt, words: words)),
            axis: .vertical
        )
        .textFieldStyle(.roundedBorder)
        .lineLimit(3 ... 8)
        .disabled(!enabled)
    }
}

/// An automatic message, edited in place. The box starts with the words that go
/// out today, so changing one of them does not mean retyping the rest, and a box
/// left blank goes back to the default.
struct AutoMessageField: View {
    let label: String
    @Binding var text: String
    let defaultText: String
    let maxLength: Int
    let enabled: Bool
    var words: [String: String] = [:]
    var hint: String?
    /// Follows the hint, such as whether an autosave went through.
    var status: String?

    @FocusState private var isFocused: Bool
    @Environment(\.appLocale) private var appLocale

    private var notes: String {
        let isCustom = customMessage(text, defaultText: defaultText) != nil
        let clear = isCustom
            ? AppStrings.translate(appLocale, "settings.autoMessageClear")
            : nil
        return [hint, clear, status].compactMap { $0 }.joined(separator: " ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            MessageBox(
                label: label,
                text: Binding(
                    get: { text },
                    set: { next in
                        if next.count <= maxLength || next.count < text.count { text = next }
                    }
                ),
                words: words,
                prompt: defaultText,
                enabled: enabled
            )
            .focused($isFocused)
            .onChange(of: isFocused) { _, focused in
                let isBlank = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                if !focused, isBlank { text = defaultText }
            }
            if !notes.isEmpty {
                Text(notes)
                    .font(.golos(12))
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.top, 6)
    }
}

// MARK: - System glue

/// Hosted Stripe pages and the fair-use policy open in the user's REAL
/// browser: App Store rules treat an embedded webview around an external
/// payment page as a violation, and an in-app Safari sheet is not sufficient.
@MainActor
func openExternal(_ url: String) {
    guard let parsed = URL(string: url) else { return }
    UIApplication.shared.open(parsed)
}

@MainActor
func copyToClipboard(_ text: String) {
    UIPasteboard.general.string = text
}

/// How loudly a ``ReachNote`` speaks.
///
/// ``neutral`` is the default because most notes explain a limit the owner has
/// already accepted. ``warn`` is for the notes that report a CONTRADICTION the
/// owner has not seen — where the setting and the copy disagree — and it exists
/// because a muted grey line reads as an optional tip, which is the one thing
/// such a note must never read as.
enum NoteTone {
    case neutral
    case warn
}

/// A quiet line under a switch, for a feature that is ON but cannot reach every
/// customer yet. Says which destinations it will not reach and why, so a switch
/// never reads as working when it is not.
///
/// #453: ``NoteTone/warn`` carries the amber of ``PillTone/warn`` — the same
/// colour this app already uses for "needs attention" — and names itself a
/// warning to VoiceOver, because the state it reports is an away message
/// promising an emergency path that is switched off. Web styles that state as
/// a warning with `role="alert"`; matching it here keeps the clients honest.
struct ReachNote: View {
    let text: String
    var tone: NoteTone = .neutral

    private var background: Color {
        switch tone {
        case .neutral: BrandColor.inset
        case .warn: BrandColor.amberBg
        }
    }

    private var foreground: Color {
        switch tone {
        case .neutral: BrandColor.muted600
        case .warn: BrandColor.overdueAmber
        }
    }

    var body: some View {
        Text(text)
            .font(.golos(12))
            .foregroundStyle(foreground)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(
                background,
                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
            )
            .padding(.top, 8)
            // SwiftUI has no `role="alert"`. Prefixing the spoken label is the
            // portable equivalent: VoiceOver conveys the severity that sighted
            // users get from the amber, instead of reading it as another tip.
            .accessibilityLabel(tone == .warn ? "Warning. \(text)" : text)
    }
}
