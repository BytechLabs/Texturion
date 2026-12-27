#if DEBUG
import AuthenticationServices
import SwiftUI
import UIKit

/// Temporary: finds out why a tap on a sign-in field opens no keyboard on iOS 17.
@MainActor
struct TypingProbe: View {
    @State private var text = ""
    @FocusState private var focus: AuthFieldKind?

    private var variant: String { TypingRecorder.argument("-probe") ?? "" }

    var body: some View {
        switch variant {
        case "plain": VStack { TextField("", text: $text).accessibilityLabel("Your name") }
        case "columnPlain": AuthColumn { TextField("", text: $text).accessibilityLabel("Your name") }
        case "columnFocused":
            AuthColumn {
                TextField("", text: $text).focused($focus, equals: .name).accessibilityLabel("Your name")
            }
        case "columnContentType":
            AuthColumn {
                TextField("", text: $text).textContentType(.name).accessibilityLabel("Your name")
            }
        case "columnFrame":
            AuthColumn {
                TextField("", text: $text).frame(height: 44).accessibilityLabel("Your name")
            }
        case "columnGrouped": AuthColumn { grouped }
        case "stackGrouped": VStack { grouped }
        case "column": AuthColumn { field }
        case "stack": VStack { field }
        case "scroll": ScrollView { VStack { field } }
        case "columnApple":
            AuthColumn {
                SignInWithAppleButton(.continue) { _ in } onCompletion: { _ in }.frame(height: 46)
                field
            }
        default: Text(verbatim: "unknown")
        }
    }

    private var field: some View {
        AuthField("Your name", text: $text, kind: .name, focus: $focus, next: .email)
    }

    /// The way the field was built before.
    private var grouped: some View {
        Group {
            if text == "never" {
                SecureField("", text: $text)
            } else {
                TextField("", text: $text)
            }
        }
        .focused($focus, equals: .name)
        .accessibilityLabel("Your name")
        .frame(height: 44)
    }
}

/// Writes down what the text fields did, for the test to print.
@MainActor
enum TypingRecorder {
    private static var lines: [String] = []
    private static var tokens: [NSObjectProtocol] = []
    private static let start = Date()

    static func argument(_ name: String) -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let at = arguments.firstIndex(of: name), arguments.indices.contains(at + 1) else { return nil }
        return arguments[at + 1]
    }

    static func startIfAsked() {
        guard argument("-probeFile") != nil, tokens.isEmpty else { return }
        _ = start
        let names: [Notification.Name] = [
            UITextField.textDidBeginEditingNotification,
            UITextField.textDidEndEditingNotification,
            UIResponder.keyboardWillShowNotification,
            UIResponder.keyboardWillHideNotification,
        ]
        for name in names {
            tokens.append(
                NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { note in
                    let what = note.name.rawValue
                    let stack = Thread.callStackSymbols.dropFirst(2).prefix(45).joined(separator: "\n      ")
                    MainActor.assumeIsolated { add(what + "\n      " + stack) }
                }
            )
        }
        Task {
            try? await Task.sleep(for: .seconds(4))
            describeFields()
            try? await Task.sleep(for: .seconds(9))
            force()
            try? await Task.sleep(for: .seconds(1))
            add("a second later: \(fields().map { $0.isFirstResponder })")
        }
    }

    private static func add(_ line: String) {
        lines.append(String(format: "%.2fs ", Date().timeIntervalSince(start)) + line)
        guard let path = argument("-probeFile") else { return }
        try? lines.joined(separator: "\n").write(toFile: path, atomically: true, encoding: .utf8)
    }

    private static func windows() -> [UIWindow] {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    }

    private static func fields() -> [UITextField] {
        var found: [UITextField] = []
        func walk(_ view: UIView) {
            if let field = view as? UITextField { found.append(field) }
            for child in view.subviews { walk(child) }
        }
        for window in windows() { walk(window) }
        return found
    }

    private static func describeFields() {
        for window in windows() {
            add("window \(type(of: window)) key \(window.isKeyWindow) hidden \(window.isHidden) \(window.frame)")
        }
        for field in fields() {
            guard let window = field.window else { continue }
            let frame = field.convert(field.bounds, to: window)
            let hit = window.hitTest(CGPoint(x: frame.midX, y: frame.midY), with: nil)
            var chain: [String] = []
            var next: UIView? = hit
            while let view = next, chain.count < 14 {
                let gestures = (view.gestureRecognizers ?? []).map { "\(type(of: $0))" }
                chain.append("\(type(of: view)) \(gestures)")
                next = view.superview
            }
            add(
                "field \(frame) enabled \(field.isEnabled) touch \(field.isUserInteractionEnabled) "
                    + "can \(field.canBecomeFirstResponder) first \(field.isFirstResponder)\n      "
                    + chain.joined(separator: "\n      ")
            )
        }
    }

    private static func force() {
        guard let field = fields().first else { return add("no field") }
        add("before asking: first \(field.isFirstResponder)")
        add("asked: \(field.becomeFirstResponder()), first \(field.isFirstResponder)")
    }
}
#endif
