import Foundation

/// What needs the member, in the order to deal with it.
enum NeedKind: String, CaseIterable, Sendable {
    case textAlert = "text_alert"
    /// A task booked for today.
    case visit
    /// A new customer nobody has answered.
    case lead
    case task
    case reminder
    case waiting
}

protocol Need {
    var kind: NeedKind { get }
    /// The conversation, or the task for a visit and a task.
    var id: String { get }
    /// When a visit starts, or when a customer who waits last said something.
    var at: String? { get }
}

/// D247: the list at the top of For you. The hand-port of
/// `packages/shared/src/needs-you.ts`, held to the same examples
/// (`vectors/needs-you.json`) as the website and Android.
enum NeedsYou {
    /// What fits on a phone with the rest of the page still in view.
    static let shown = 5

    /// "Show all" is a press and a line of its own, so it has to be worth more than two rows.
    private static let worthFolding = 3

    /// Every need in order, each thing once: a conversation there for two reasons keeps the first.
    static func inOrder<Row: Need>(_ needs: [Row]) -> [Row] {
        var listed = Set<String>()
        var rows: [Row] = []
        for kind in NeedKind.allCases {
            let ofKind = needs.filter { $0.kind == kind }
            for need in sorted(ofKind, kind) {
                let thing = kind == .task || kind == .visit ? "task" : "conversation"
                if listed.insert("\(thing) \(need.id)").inserted { rows.append(need) }
            }
        }
        return rows
    }

    /// The few to show first. Today's visits all show, however many there are, because
    /// somebody who thinks the day is over goes home. Every other kind there is keeps a place.
    /// One or two are never left out alone.
    static func first<Row: Need>(_ inOrder: [Row], limit: Int = shown) -> [Row] {
        guard inOrder.count > limit else { return inOrder }
        var kept = Set(NeedKind.allCases.compactMap { kind in inOrder.firstIndex(where: { $0.kind == kind }) })
        kept.formUnion(inOrder.indices.filter { inOrder[$0].kind == .visit })
        for index in inOrder.indices where kept.count < limit { kept.insert(index) }
        guard inOrder.count - kept.count >= worthFolding else { return inOrder }
        return kept.sorted().map { inOrder[$0] }
    }

    /// Visits run through the day. Customers run newest first, so an old "thanks!" nobody
    /// answered never hides this morning's.
    private static func sorted<Row: Need>(_ needs: [Row], _ kind: NeedKind) -> [Row] {
        guard kind == .visit || kind == .lead || kind == .waiting else { return needs }
        return needs.enumerated()
            .sorted { left, right in
                let (one, next) = (time(left.element), time(right.element))
                // `sorted` may reorder equals, so the order they came in breaks a tie.
                if one == next { return left.offset < right.offset }
                return kind == .visit ? one < next : one > next
            }
            .map(\.element)
    }

    private static func time(_ need: some Need) -> Date { parseWireTimestamp(need.at) ?? .distantPast }
}
