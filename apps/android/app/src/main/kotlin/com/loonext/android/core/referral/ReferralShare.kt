package com.loonext.android.core.referral

import android.content.Context
import android.content.Intent
import com.loonext.android.core.i18n.AppStrings
import com.loonext.android.core.model.ReferralsView

/**
 * #288 — the message and the link an owner sends to another business.
 *
 * The hand-port of `packages/shared/src/referral-share.ts`; `ReferralShareTest`
 * holds the two together, because one message has to say the same thing from the
 * phone and from the laptop.
 *
 * ## What this is not
 *
 * The product still distributes nothing. The message goes to Android's own share
 * sheet — the owner's Messages, WhatsApp or email, their own number, their choice
 * of recipient. Nothing leaves through the carrier and we never learn who saw it.
 * That boundary is why this is not the mass-texting D4 and D11 exclude.
 */
object ReferralShare {

    const val TITLE_KEY: String = "domain.referralTitle"

    /** What the referrer gets, and when. The card and the ask both say it. */
    const val REWARD_LINE_KEY: String = "domain.referralRewardLine"

    const val ACTION_KEY: String = "domain.referralAction"

    /** Copies the link alone, for somebody writing their own message. */
    const val COPY_KEY: String = "domain.referralCopy"

    const val ASK_DISMISS_KEY: String = "domain.referralAskDismiss"

    /**
     * The four states a referral passes through, in the words the referrer reads.
     *
     * An unknown stage returns the raw value rather than throwing: a server ahead
     * of this build must not crash a settings screen.
     */
    fun stageLabel(stage: String, locale: String? = null): String = when (stage) {
        "invited" -> AppStrings.translate(locale, "domain.referralStageInvited")
        "signed_up" -> AppStrings.translate(locale, "domain.referralStageSignedUp")
        "active" -> AppStrings.translate(locale, "domain.referralStageActive")
        "rewarded" -> AppStrings.translate(locale, "domain.referralStageRewarded")
        "voided" -> AppStrings.translate(locale, "domain.referralStageVoided")
        else -> stage
    }

    /**
     * The message as it is shared: a sentence about us, then the link.
     *
     * [link] is null when the server has no site origin configured, and then the
     * code carries the referral on its own. The blank line keeps the link tappable
     * in messaging apps that would run it into the last word.
     */
    fun shareText(link: String?, code: String, locale: String? = null): String {
        val note = AppStrings.translate(locale, "domain.referralNote")
        val invitation = link ?: AppStrings.translate(
            locale,
            "domain.referralCodeFallback",
            mapOf("code" to code),
        )
        return "$note\n\n$invitation"
    }

    /** Opens the share sheet, where the owner edits the message and picks who gets it. */
    fun share(context: Context, referrals: ReferralsView, locale: String?) {
        val send = Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, shareText(referrals.link, referrals.code, locale))
        // A stripped fleet tablet with no app that accepts text would crash here.
        runCatching {
            context.startActivity(
                Intent.createChooser(send, AppStrings.translate(locale, TITLE_KEY)),
            )
        }
    }

    /**
     * The headline, in their numbers.
     *
     * The ask opens with what THEY did, not with what we want. An owner who reads
     * "you replied to 37 customers this month" has been handed a fact about their
     * own business before being asked for anything.
     */
    fun askHeadline(customers: Int, locale: String? = null): String =
        if (customers == 1) {
            AppStrings.translate(locale, "domain.referralAskHeadlineOne")
        } else {
            AppStrings.translate(
                locale,
                "domain.referralAskHeadlineMany",
                mapOf("count" to customers.toString()),
            )
        }
}
