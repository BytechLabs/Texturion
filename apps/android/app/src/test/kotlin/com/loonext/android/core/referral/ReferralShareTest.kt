package com.loonext.android.core.referral

import com.loonext.android.core.i18n.AppStrings
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #288 — the message an owner shares, and that this phone's words are the laptop's.
 *
 * This is the one message in the product a customer sends to somebody who has
 * never heard of us. The parity tests read `packages/shared/src/referral-share.ts`,
 * because this is a hand-port and nothing about Kotlin says the original stayed
 * put.
 */
class ReferralShareTest {

    private val note = AppStrings.translate(null, "domain.referralNote")

    @Test
    fun `the link goes on its own line under the message`() {
        assertEquals(
            "$note\n\nhttps://loonext.com/?ref=ABCD2345",
            ReferralShare.shareText("https://loonext.com/?ref=ABCD2345", "ABCD2345"),
        )
    }

    @Test
    fun `with no link configured the code carries the referral`() {
        assertEquals(
            "$note\n\nUse my code ABCD2345 when you sign up.",
            ReferralShare.shareText(null, "ABCD2345"),
        )
    }

    @Test
    fun `the headline does not say 1 customers`() {
        assertEquals("You replied to 1 customer this month.", ReferralShare.askHeadline(1))
        assertEquals("You replied to 37 customers this month.", ReferralShare.askHeadline(37))
    }

    @Test
    fun `a stage this build does not know reads as itself rather than crashing`() {
        // A server ahead of this app. One unfamiliar row on a settings card is
        // recoverable; a crash where the card used to be is not.
        assertEquals("Up and running", ReferralShare.stageLabel("signed_up"))
        assertEquals("kaleidoscope", ReferralShare.stageLabel("kaleidoscope"))
    }

    @Test
    fun `the message promises nothing the product does not do`() {
        // A crew can run several numbers, so "one number" is not ours to claim.
        assertFalse(note.contains("one number", ignoreCase = true))
    }

    // ---------------------------------------------------- against the original

    private fun repoFile(relative: String): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relative)
            if (candidate.exists()) return candidate.readText()
            dir = dir.parentFile
        }
        throw AssertionError("$relative not found from ${File("").absolutePath}")
    }

    private fun shared(): String = repoFile("packages/shared/src/referral-share.ts")

    /**
     * The web catalogue's ENGLISH half, which is where the shared module's
     * sentences went.
     *
     * #228 moved `referral-share.ts` from holding sentences to naming keys, so
     * a `contains` against that file asks whether it holds a paragraph it no
     * longer holds. The guard's job is unchanged — this client must not drift
     * from the shared vocabulary — so it follows the words rather than being
     * deleted.
     *
     * Sliced to the English half: the French holds the same keys, and a
     * `contains` over the whole file would be asking whether a sentence
     * appears in EITHER language.
     */
    private fun catalogue(): String =
        repoFile("apps/web/src/i18n/sections/domain.ts")
            .substringAfter("export const domainEn")
            .substringBefore("export const domainFr")

    @Test
    fun `every sentence a crew might send matches the shared module`() {
        val source = catalogue()
        for (key in listOf(
            "domain.referralNote",
            ReferralShare.TITLE_KEY,
            ReferralShare.ACTION_KEY,
            ReferralShare.COPY_KEY,
            ReferralShare.REWARD_LINE_KEY,
            ReferralShare.ASK_DISMISS_KEY,
        )) {
            val copy = AppStrings.translate(null, key)
            // Long strings wrap across lines with `+` in both files, so the
            // comparison is against the source with those joins collapsed
            // rather than against the raw text.
            assertTrue(
                "this copy has drifted from the shared module: $copy",
                joined(source).contains(copy),
            )
        }
    }

    @Test
    fun `the stage labels match the shared module, all five`() {
        /*
         * #228: the shared module maps each stage to a KEY, and the catalogue
         * says what the key means. Pinning the whole chain rather than half of
         * it — a stage pointed at the wrong key and a key with the wrong words
         * are different bugs and this catches both.
         */
        val declared = Regex("""REFERRAL_STAGE_LABELS[^=]*= \{([^}]+)\}""")
            .find(joined(shared()))
            ?.groupValues
            ?.get(1)
            ?: throw AssertionError("REFERRAL_STAGE_LABELS is no longer an object literal")
        val pairs = Regex("""(\w+): "(domain\.\w+)"""").findAll(declared)
            .associate { it.groupValues[1] to it.groupValues[2] }
        assertEquals(5, pairs.size)

        val words = catalogue()
        for ((stage, key) in pairs) {
            val label = ReferralShare.stageLabel(stage)
            assertTrue(
                "the label for '$stage' has drifted from the catalogue: `$label`",
                joined(words).contains(label),
            )
            assertTrue(
                "'$stage' names $key, which the catalogue does not answer",
                words.contains(key.removePrefix("domain.") + ":"),
            )
        }
    }

    @Test
    fun `the fallback sentence for a missing link matches too`() {
        /*
         * #228: the sentence moved to the catalogue, so the assertion follows
         * it — and splits, the way the stage-label test above already does.
         *
         * Pointing BOTH halves at the catalogue is the trap: the key half
         * would search a file that never held keys and pass on an empty
         * comparison. So the shared module is asked which key it names, and
         * the catalogue is asked what that key says.
         */
        assertTrue(
            "referralShareText no longer names the fallback key",
            joined(shared()).contains("\"domain.referralCodeFallback\""),
        )
        assertTrue(
            "the fallback sentence has drifted from the catalogue",
            joined(catalogue()).contains("Use my code {code} when you sign up."),
        )
    }

    /**
     * The TypeScript source with its multi-line string concatenations joined.
     *
     * `"a " +\n  "b"` in the file is the single string `"a b"` at runtime, and a
     * literal `contains` against the raw text would fail on every sentence long
     * enough to wrap — which is most of them here.
     */
    private fun joined(source: String): String =
        source.replace(Regex(""""\s*\+\s*\n\s*""""), "")
}
