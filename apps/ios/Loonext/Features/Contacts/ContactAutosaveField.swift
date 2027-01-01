import SwiftUI

/// One detail in the Edit form. It saves by itself a moment after the last keystroke, and a
/// blank one clears what was there.
struct ContactAutosaveField: View {
    private enum SaveState {
        case idle, saving, saved, failed
    }

    let label: String
    let initial: String
    let maxLength: Int
    let placeholder: String
    let multiline: Bool
    let keyboard: UIKeyboardType
    /// The form this is part of, so that closing it waits for this field, by the name it has there.
    let saves: FormSaves
    let name: String
    private let writeField: (_ value: String?, _ was: String) async throws -> Void

    @State private var value: String
    @State private var autosave: DebouncedTextSave
    @State private var saveState: SaveState = .idle

    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    init(
        label: String,
        initial: String,
        maxLength: Int,
        placeholder: String,
        multiline: Bool = false,
        keyboard: UIKeyboardType = .default,
        saves: FormSaves,
        name: String,
        save: @escaping (_ value: String?, _ was: String) async throws -> Void
    ) {
        self.label = label
        self.initial = initial
        self.maxLength = maxLength
        self.placeholder = placeholder
        self.multiline = multiline
        self.keyboard = keyboard
        self.saves = saves
        self.name = name
        writeField = save
        _value = State(initialValue: initial)
        _autosave = State(initialValue: DebouncedTextSave(initial))
    }

    var body: some View {
        ContactFormField(label: label, status: statusLine) {
            TextField(placeholder, text: Binding(
                get: { value },
                set: { next in
                    value = String(next.prefix(maxLength))
                    autosave.schedule(value, save: persist)
                }
            ), axis: multiline ? .vertical : .horizontal)
                .contactFormInput()
                .lineLimit(multiline ? 3 ... 8 : 1 ... 1)
                .keyboardType(keyboard)
                .textInputAutocapitalization(keyboard == .emailAddress ? .never : .sentences)
                .accessibilityLabel(label)
            if saveState == .failed {
                ContactFieldError(text: AppStrings.translate(appLocale, "contactsTasks.saveFailed"))
            }
        }
        .onChange(of: initial) { previous, latest in
            guard saveState == .idle, value == previous else { return }
            value = latest
            autosave = DebouncedTextSave(latest)
            saves.join(name, autosave)
        }
        .onAppear { saves.join(name, autosave) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { autosave.flush() }
        }
    }

    private func persist(_ value: String, over was: String) async -> Bool {
        saveState = .saving
        do {
            try await writeField(value.isEmpty ? nil : value, was)
            saveState = .saved
            return true
        } catch {
            saveState = .failed
            return false
        }
    }

    private var statusLine: String? {
        switch saveState {
        case .idle, .failed: nil
        case .saving: AppStrings.translate(appLocale, "common.saving")
        case .saved: AppStrings.translate(appLocale, "common.saved")
        }
    }
}

/// A field in the Edit form: what it is, how its saving goes, and the control.
struct ContactFormField<Content: View>: View {
    let label: String
    var status: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                FieldLabel(label)
                Spacer(minLength: 0)
                if let status {
                    Text(status)
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// What is wrong with one field, under it. It moves nothing, because by then somebody can be
/// typing in the next one.
struct ContactFieldError: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.golos(13))
            .foregroundStyle(BrandColor.destructive)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Why something that was pressed didn't work, brought into view: what was pressed can be the
/// last thing on the screen, with this under its edge.
struct ContactFormError: View {
    let text: String

    @State private var place = UUID()
    @Environment(\.bringIntoView) private var bringIntoView

    var body: some View {
        ContactFieldError(text: text)
            .id(place)
            .task(id: text) { bringIntoView(place) }
    }
}

private struct BringIntoViewKey: EnvironmentKey {
    static let defaultValue: @MainActor @Sendable (UUID) -> Void = { _ in }
}

extension EnvironmentValues {
    var bringIntoView: @MainActor @Sendable (UUID) -> Void {
        get { self[BringIntoViewKey.self] }
        set { self[BringIntoViewKey.self] = newValue }
    }
}

extension View {
    func contactFormInput() -> some View {
        font(.golos(15)).textFieldStyle(.roundedBorder)
    }

    /// Lets each `ContactFormError` in this scroll view scroll to itself.
    func showsFormErrors(_ proxy: ScrollViewProxy) -> some View {
        environment(\.bringIntoView, { place in withAnimation { proxy.scrollTo(place) } })
    }
}
