import Observation
import SwiftUI

extension View {
    /// Shows what the app says and asks over whatever screen is up: `AppRouter.notice`, and the
    /// texts customers could get. The shell has this, and so has what covers the shell and stays
    /// open after a change. Only the one on top draws.
    func appNotices(bottom: CGFloat) -> some View {
        modifier(AppNotices(bottom: bottom))
    }
}

@MainActor
@Observable
private final class NoticePlaces {
    static let shared = NoticePlaces()
    var open: [UUID] = []
}

@MainActor
private struct AppNotices: ViewModifier {
    let bottom: CGFloat

    @ObservedObject private var router = AppRouter.shared
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if NoticePlaces.shared.open.last == id { notices }
            }
            .onAppear {
                if !NoticePlaces.shared.open.contains(id) { NoticePlaces.shared.open.append(id) }
            }
            .onDisappear { NoticePlaces.shared.open.removeAll { $0 == id } }
    }

    private var notices: some View {
        ZStack(alignment: .bottom) {
            if let question = AskToText.shared.question {
                TextQuestionCard(question: question, bottom: bottom)
            }
            if let notice = router.notice {
                ToastView(notice: notice) { router.notice = nil }
                    .padding(.bottom, bottom)
                    .task(id: notice.id) {
                        do {
                            try await Task.sleep(for: .seconds(notice.seconds))
                        } catch {
                            return
                        }
                        if router.notice?.id == notice.id { router.notice = nil }
                    }
            }
        }
    }
}
