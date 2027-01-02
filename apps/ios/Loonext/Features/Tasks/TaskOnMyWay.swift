import SwiftUI

/// What the customer was told about today's visit.
struct ToldCustomer {
    let words: String
    var state = State.holds

    enum State {
        case holds
        /// The visit got a later time and nobody has written to them about it.
        case outdated
        /// It never reached them.
        case failed
    }

    var ink: Color {
        switch state {
        case .holds: BrandColor.ink
        case .outdated: LeadTone.late.ink
        case .failed: BrandColor.destructive
        }
    }
}

extension ToldCustomer {
    /// "Sam arrives about 9:20 AM", or "Still expects Sam about 9:20 AM". Nil once they are there, or when nobody
    /// said anything.
    init?(_ said: TaskOnMyWay, clock: TaskClock, locale: String?, meUserId: String, nameOf: (String) -> String?) {
        if let coming = said.coming, let thereAt = parseWireTimestamp(coming.there_at),
           OnMyWay.isDriving(thereAt, now: clock.now) {
            let isMe = coming.by == meUserId
            let name = nameOf(coming.by) ?? AppStrings.translate(locale, "contactsTasks.teammate")
            let time = taskTime(thereAt, clock: clock, locale: locale)
            self.init(words: AppStrings.translate(
                locale, isMe ? "thread.leadYouOnTheWay" : "thread.leadOnTheWay", ["name": name, "time": time]
            ))
        } else if let expected = said.expected, let thereAt = parseWireTimestamp(expected.there_at) {
            let isMe = expected.by == meUserId
            let name = nameOf(expected.by) ?? AppStrings.translate(locale, "thread.sysATeammate")
            let time = taskTime(thereAt, clock: clock, locale: locale)
            self.init(words: AppStrings.translate(
                locale, isMe ? "contactsTasks.stillExpectsYou" : "contactsTasks.stillExpects",
                ["name": name, "time": time]
            ), state: .outdated)
        } else if said.failed {
            self.init(words: AppStrings.translate(locale, "inbox.forYouTextFailed"), state: .failed)
        } else {
            return nil
        }
    }
}

/// The button that tells the customer somebody is driving there, on the day of the visit (D296),
/// or that it will be later (D313). On the road only that is left to say, in the same place.
@MainActor
func onMyWayStep(
    _ choices: [OnMyWayChoice], locale: String?, onLate: (@MainActor () -> Void)? = nil,
    onChoose: @escaping @MainActor (OnMyWayChoice) -> Void
) -> NextStep? {
    let late = onLate.map {
        LineAction(id: "late", label: AppStrings.translate(locale, "contactsTasks.planLate"), onSelect: $0)
    }
    guard !choices.isEmpty else { return late.map { NextStep(label: $0.label, actions: [$0]) } }
    return NextStep(
        label: AppStrings.translate(locale, OnMyWay.Copy.action),
        actions: choices.map { choice in
            LineAction(id: String(choice.minutes), label: OnMyWay.presetLabel(choice.minutes)) { onChoose(choice) }
        },
        // It says that pressing one sends a text, so that is no surprise.
        heading: AppStrings.translate(locale, OnMyWay.Copy.prompt),
        instead: late
    )
}
