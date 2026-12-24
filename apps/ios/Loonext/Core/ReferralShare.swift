import Foundation

/// #288 — the message and the link an owner sends to another business.
///
/// The hand-port of `packages/shared/src/referral-share.ts`; `ReferralShareTests`
/// holds the two together, because one message has to say the same thing from the
/// phone and from the laptop.
///
/// ## What this is not
///
/// The product still distributes nothing. The message goes to the system share
/// sheet: the owner's Messages, WhatsApp or email, their own number, their choice
/// of recipient. Nothing leaves through the carrier and we never learn who saw it.
/// That boundary is why this is not the mass-texting D4 and D11 exclude.
enum ReferralShare {

    static let titleKey = "domain.referralTitle"

    /// What the referrer gets, and when. The card and the ask both say it.
    static let rewardLineKey = "domain.referralRewardLine"

    static let actionKey = "domain.referralAction"

    /// Copies the link alone, for somebody writing their own message.
    static let copyKey = "domain.referralCopy"

    static let askDismissKey = "domain.referralAskDismiss"

    /// The four states a referral passes through, in the words the referrer reads.
    ///
    /// An unknown stage returns the raw value rather than an empty string: a server
    /// ahead of this build must not leave a blank row.
    static func stageLabel(_ stage: String, locale: String? = nil) -> String {
        switch stage {
        case "invited": return AppStrings.translate(locale, "domain.referralStageInvited")
        case "signed_up": return AppStrings.translate(locale, "domain.referralStageSignedUp")
        case "active": return AppStrings.translate(locale, "domain.referralStageActive")
        case "rewarded": return AppStrings.translate(locale, "domain.referralStageRewarded")
        case "voided": return AppStrings.translate(locale, "domain.referralStageVoided")
        default: return stage
        }
    }

    /// The message as it is shared: a sentence about us, then the link.
    ///
    /// `link` is nil when the server has no site origin configured, and then the
    /// code carries the referral on its own. The blank line keeps the link tappable
    /// in messaging apps that would run it into the last word.
    static func shareText(link: String?, code: String, locale: String? = nil) -> String {
        let note = AppStrings.translate(locale, "domain.referralNote")
        let invitation = link
            ?? AppStrings.translate(locale, "domain.referralCodeFallback", ["code": code])
        return "\(note)\n\n\(invitation)"
    }

    /// The headline, in their numbers.
    ///
    /// The ask opens with what THEY did, not with what we want. An owner who reads
    /// "you replied to 37 customers this month" has been handed a fact about their
    /// own business before being asked for anything.
    static func askHeadline(_ customers: Int, locale: String? = nil) -> String {
        customers == 1
            ? AppStrings.translate(locale, "domain.referralAskHeadlineOne")
            : AppStrings.translate(
                locale,
                "domain.referralAskHeadlineMany",
                ["count": String(customers)]
            )
    }
}
