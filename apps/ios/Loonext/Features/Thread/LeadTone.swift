import SwiftUI

/// Which kind of thing the line under the name leads with, told by its colour before
/// a word is read (D245).
enum LeadTone {
    case good, today, failed, late, note, plain

    var fill: Color {
        switch self {
        case .good: return BrandColor.bubbleIn
        case .today: return BrandColor.today
        case .failed: return BrandColor.failed
        case .late: return BrandColor.late
        case .note: return BrandColor.note
        case .plain: return BrandColor.paper
        }
    }

    var ink: Color {
        switch self {
        case .good, .plain: return BrandColor.ink
        case .today: return BrandColor.onToday
        case .failed: return BrandColor.failedInk
        case .late: return BrandColor.lateInk
        case .note: return BrandColor.noteInk
        }
    }
}
