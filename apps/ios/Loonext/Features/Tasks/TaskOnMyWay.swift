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

    /// The same signs as on For you and in the conversation.
    var sign: String? {
        switch state {
        case .holds: nil
        case .outdated: "exclamationmark.triangle"
        case .failed: "exclamationmark.bubble"
        }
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

extension TaskOnMyWay {
    /// While somebody is being asked about the text with the new time, this says no less but asks nothing:
    /// the question is the one place that does. Once they press Send, the old time is forgotten.
    func whileAsking(_ isAsked: Bool) -> TaskOnMyWay {
        var said = self
        if isAsked {
            said.tell = false
            said.late = false
            said.choices = []
        } else if sending == true {
            said.expected = nil
        }
        return said
    }
}

/// Brings back the text with the time a visit has now, for a customer who still expects the old one (D313).
@MainActor
func tellThemStep(locale: String?, onTell: @escaping @MainActor () -> Void) -> NextStep {
    let label = AppStrings.translate(locale, "contactsTasks.tellThem")
    return NextStep(
        label: label, actions: [LineAction(id: "tell", label: label, onSelect: onTell)],
        isBusy: AskToText.shared.isFetching
    )
}

/// The button that tells the customer somebody is driving there, on the day of the visit (D296),
/// or that it will be later (D313). On the road only that is left to say, in the same place.
/// Somebody who still expects an earlier time hears that first.
@MainActor
func onMyWayStep(
    _ choices: [OnMyWayChoice], locale: String?, onTell: (@MainActor () -> Void)? = nil,
    onLate: (@MainActor () -> Void)? = nil, onChoose: @escaping @MainActor (OnMyWayChoice) -> Void
) -> NextStep? {
    if let onTell { return tellThemStep(locale: locale, onTell: onTell) }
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
