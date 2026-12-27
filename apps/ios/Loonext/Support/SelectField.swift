import SwiftUI

/// One choice in a `SelectField`. `detail` is one line that says what the choice means.
struct SelectOption<Value: Hashable> {
    let value: Value
    let title: String
    var detail: String?
    /// Shown in the open list but not choosable: a value another row already holds, or the
    /// "not answered yet" placeholder.
    var isDisabled: Bool
    var copyValue: String?

    init(_ value: Value, title: String, detail: String? = nil, isDisabled: Bool = false, copyValue: String? = nil) {
        self.value = value
        self.title = title
        self.detail = detail
        self.isDisabled = isDisabled
        self.copyValue = copyValue
    }
}

/// #746: the one simple select, for a short list of single choices (web: `SimpleSelect`).
///
/// The closed field is drawn like Android's: a wash of ink holding the chosen title and a
/// chevron, so it reads as something to press. A choice's `detail` is under its title in
/// the open list, and in one line under the field for the chosen option. A `selected`
/// value that is not in `options` shows an empty field, so a caller adds the stored value
/// to `options`.
///
/// A phone number that can be chosen can also be copied from the open list. With one
/// number there is nothing to choose, so it is only the number.
///
/// A long list found by typing (time zones, teammates) is `SearchablePicker`; a few
/// options with consequences each are `ChoiceCards`. `SelectFieldPatternGuardTests`
/// fails on a hand-built `Picker` elsewhere.
struct SelectField<Value: Hashable>: View {
    let options: [SelectOption<Value>]
    let selected: Value
    /// The question the field answers, spoken with the answer by VoiceOver.
    let label: String
    var enabled: Bool
    /// Draw the chosen option's detail under the field. Off where the field sits in a
    /// crowded row and the detail is in the open list only.
    var showsDetail: Bool
    var fillsWidth: Bool
    /// A header choice uses the paper icon button and speaks the selected value.
    var triggerIcon: String?
    /// The words and the arrow alone, for a list with one on every row.
    var quiet: Bool
    /// The workspace's only number, to copy from this menu while no list of numbers is drawn.
    var onlyLine: PhoneNumberSummary?
    let onSelect: @MainActor (Value) -> Void

    @Environment(\.appLocale) private var appLocale

    init(
        options: [SelectOption<Value>],
        selected: Value,
        label: String,
        enabled: Bool = true,
        showsDetail: Bool = true,
        fillsWidth: Bool = false,
        triggerIcon: String? = nil,
        quiet: Bool = false,
        onlyLine: PhoneNumberSummary? = nil,
        onSelect: @escaping @MainActor (Value) -> Void
    ) {
        self.options = options
        self.selected = selected
        self.label = label
        self.enabled = enabled
        self.showsDetail = showsDetail
        self.fillsWidth = fillsWidth
        self.triggerIcon = triggerIcon
        self.quiet = quiet
        self.onlyLine = onlyLine
        self.onSelect = onSelect
    }

    private var chosen: SelectOption<Value>? {
        options.first(where: { $0.value == selected })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if options.count == 1, let chosen, let number = chosen.copyValue {
                CopyablePhoneNumber(number: number, label: chosen.title, minimumHeight: 44)
            } else {
                menu
            }
            if showsDetail, let detail = chosen?.detail {
                Text(detail)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var menu: some View {
        Menu {
            ForEach(options.indices, id: \.self) { index in
                choice(options[index])
            }
            if let number = chosen?.copyValue {
                Divider()
                copyButton(number)
            }
            if let onlyLine, let number = onlyLine.number_e164 {
                Section(phoneLineName(onlyLine)) { copyButton(number) }
            }
        } label: {
            if let triggerIcon {
                PaperIconButton.icon(systemImage: triggerIcon, foreground: BrandColor.muted700)
                    .contentShape(Circle())
            } else if quiet {
                HStack(spacing: 4) {
                    Text(chosen?.title ?? "").font(.golos(15))
                    Image(systemName: "chevron.down")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .accessibilityHidden(true)
                }
                .foregroundStyle(BrandColor.muted600)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            } else {
                SelectTrigger(text: chosen?.title ?? "", fillsWidth: fillsWidth)
            }
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityValue(chosen?.title ?? "")
    }

    private func copyButton(_ number: String) -> some View {
        Button(AppStrings.translate(appLocale, "contactsTasks.copyNumber"), systemImage: "doc.on.doc") {
            copyPhoneNumber(number, locale: appLocale)
        }
    }

    private func choice(_ option: SelectOption<Value>) -> some View {
        Toggle(isOn: Binding(
            get: { option.value == selected },
            set: { _ in
                if option.value != selected { onSelect(option.value) }
            }
        )) {
            Text(option.title)
            if let detail = option.detail {
                Text(detail)
            }
        }
        .disabled(option.isDisabled)
    }
}

/// The closed field both `SelectField` and `SearchablePicker` draw, so they read as one
/// control. The wash is the `.secondary` button's.
struct SelectTrigger: View {
    let text: String
    var fillsWidth = false
    /// Pressing it goes to where this is changed, and opens no list.
    var goesElsewhere = false

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        HStack(spacing: 8) {
            Text(text)
                .font(.golos(15, weight: .medium))
                .lineLimit(dynamicTypeSize.isAccessibilitySize ? 3 : 1)
                .multilineTextAlignment(.leading)
            if fillsWidth { Spacer(minLength: 0) }
            Image(systemName: goesElsewhere ? "chevron.right" : "chevron.down")
                .font(.scaled(IconSize.small, weight: .medium))
                .accessibilityHidden(true)
        }
        .foregroundStyle(BrandColor.ink)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(minWidth: 44, minHeight: 44)
        .background(BrandColor.ink.opacity(0.1), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .contentShape(Rectangle())
        .opacity(isEnabled ? 1 : 0.4)
    }
}
