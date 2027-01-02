package com.loonext.android.ui.common

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import com.loonext.android.core.model.LeadSourceCount
import com.loonext.android.core.model.PipelineReport
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.core.model.ResponseTimeMember
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.core.model.ResponseTimeSide
import com.loonext.android.core.model.SatisfactionMember
import com.loonext.android.core.model.SatisfactionReport
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.features.foryou.LeadSourcesCard
import com.loonext.android.features.foryou.PipelineCard
import com.loonext.android.features.foryou.ResponseTimeCard
import com.loonext.android.features.foryou.SatisfactionCard
import com.loonext.android.ui.theme.LoonextTheme
import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * #540 / #556 — a picture of the phone, on a machine with no phone.
 *
 * ## Why this exists
 *
 * Both issues are stuck on the same sentence: *"it needs eyes on the two phone
 * dashboards."* There is no emulator on this machine, no attached device and no
 * system image — checked, not assumed: `D:\Android\sdk` holds build-tools,
 * platforms and platform-tools, and no `emulator/` or `system-images/` at all.
 * So every visual claim about Android has been "it compiles", which is the
 * weaker claim, and #540 says so in its own words.
 *
 * Robolectric's NATIVE graphics mode draws with the real Skia pipeline rather
 * than the no-op canvas the default mode uses. That turns a compose test into
 * an actual bitmap: the same pixels the phone would draw, produced by `gradlew
 * testDebugUnitTest` with no device anywhere.
 *
 * ## What this is NOT
 *
 * It is not a golden-image test and deliberately does not compare against a
 * checked-in reference. A pixel-diff on a text-heavy surface fails on a font
 * hinting change and teaches everybody to regenerate goldens without looking,
 * which is worse than nothing.
 *
 * What it asserts is that the surface DREW — a non-blank bitmap of the expected
 * shape — and what it produces is a PNG somebody can open. The assertion stops
 * the harness rotting silently; the file is the actual deliverable.
 *
 * The blank check is the load-bearing half. A Compose surface that fails to
 * measure renders a uniform background and every other assertion in the suite
 * still passes, which is exactly the failure mode "it compiles" already misses.
 *
 * ## THE LIMITATION, WRITTEN DOWN BECAUSE IT ALREADY CAUGHT ME
 *
 * These compose a card DIRECTLY. That is not the app: `Shell.kt` wraps every
 * tab's content in `contentMaxWidth()`, which caps at 640dp and centres on wide
 * viewports (#180). A card rendered here has no shell above it, so at a tablet
 * qualifier it stretches to the full window — and it looks exactly like a
 * layout defect.
 *
 * I believed that picture, "fixed" a stretch that only existed in this harness,
 * and shipped a second cap inside an already-capped container before reading
 * `WindowSize.kt`. The rule for anything about WIDTH, INSETS or SAFE AREAS is
 * therefore: check the shell before believing the picture. What these renders
 * are trustworthy about is what a card draws INSIDE the width it is given —
 * glyphs, arcs, wrapping, alignment, and whether anything drew at all.
 *
 * The wide-window test below applies the shell's own cap by hand for exactly
 * this reason: without it, the picture is of a layout the product never ships.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class DashboardScreenshotTest {

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun `the measures row draws something, and it is written to a png`() {
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    ProportionRing(
                        value = 3f,
                        total = 4f,
                        label = "3 of 4 new customers answered",
                        color = MaterialTheme.colorScheme.primary,
                        size = 64.dp,
                    )
                }
            }
        }
        compose.waitForIdle()

        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "measures-row")

        assertTrue("the surface has no width", bitmap.width > 0)
        assertTrue("the surface has no height", bitmap.height > 0)
        assertTrue("nothing was drawn — the surface is one flat colour", drewSomething(bitmap))
    }

    @Test
    fun `the lead sources panel draws with data`() {
        val report = LeadSourceReport(
            days = 30,
            sources = listOf(
                LeadSourceCount("s1", "Google", by_number = 6, by_person = 2, total = 8),
                LeadSourceCount("s2", "Word of mouth", by_person = 5, total = 5),
                LeadSourceCount("s3", "Van sign", by_person = 2, total = 2),
            ),
            unknown = 3,
            total = 18,
            coverage = 0.83,
        )
        assertTrue("sources-with-data drew nothing", drawPanel("sources-with-data", report))
    }

    @Test
    fun `the lead sources panel draws when no sources are set up`() {
        // #540's own words: "both of the sources panel's states were changed
        // rather than only the one with data in it (the empty one is what a new
        // crew sees first)". One test each, because the compose rule takes
        // setContent once per test — looping both through one test throws.
        //
        // THE FIXTURE MATTERS AND MY FIRST ONE WAS WRONG. `LeadSourceReport()`
        // is total = 0, which the card returns early on by design ("Silence,
        // not a zero" — pinned below). The state this issue means is a month
        // that HAPPENED with no sources configured: every conversation lands in
        // unknown, and the card explains that rather than drawing an empty
        // chart.
        val nothingConfigured = LeadSourceReport(
            days = 30,
            sources = emptyList(),
            unknown = 12,
            total = 12,
        )
        assertTrue(
            "sources-none-configured drew nothing",
            drawPanel("sources-none-configured", nothingConfigured),
        )
    }

    @Test
    fun `the lead sources panel draws the website row`() {
        // #232. "Your website" is the longest label this list has ever had to
        // draw, and the name column is a fixed 112dp before the bar — long
        // enough to truncate is exactly the kind of thing that only shows up in
        // a picture. Ranked first here because that is what its count earns.
        val report = LeadSourceReport(
            days = 30,
            sources = listOf(
                LeadSourceCount("s1", "Google", by_number = 6, by_person = 2, total = 8),
                LeadSourceCount("s2", "Word of mouth", by_person = 5, total = 5),
            ),
            widget = 14,
            unknown = 3,
            total = 30,
            coverage = 0.9,
        )
        assertTrue("sources-with-website drew nothing", drawPanel("sources-with-website", report))
    }

    @Test
    fun `the quotes panel draws`() {
        // #540: "quotes gets a bar, because that panel asks what the month is
        // MADE OF — won, still waiting on the customer, gone quiet". Rendered
        // so the three parts can be seen to be three parts.
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    PipelineCard(
                        onOpenConversation = {},
                        report = PipelineReportResponse(
                            days = 30,
                            current = PipelineReport(
                                quoted = 6,
                                won = 2,
                                lost = 0,
                                open = 4,
                                median_days_to_win = 3.0,
                            ),
                            previous = PipelineReport(quoted = 4, won = 1, lost = 1, open = 2),
                            win_rate = 33,
                            previous_win_rate = 25,
                        ),
                    )
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "quotes")
        assertTrue("quotes drew nothing", drewSomething(bitmap))
    }

    @Test
    fun `the quotes panel never prints a rate it has just called uncallable`() {
        // The defect the screenshot found: `pipelineInsight` withholds its
        // sentence below five decided jobs — "a 100% win rate off two quotes is
        // noise presented as an achievement" — and the card printed that very
        // rate at headline size beside the words "too early to call a win
        // rate". The panel contradicted itself, on all three clients.
        compose.setContent {
            LoonextTheme {
                PipelineCard(
                    onOpenConversation = {},
                    report = PipelineReportResponse(
                        current = PipelineReport(quoted = 6, won = 2, lost = 0, open = 4),
                        previous = PipelineReport(quoted = 4, won = 1, lost = 1, open = 2),
                        win_rate = 33,
                        previous_win_rate = 25,
                        insight = null,
                    ),
                )
            }
        }

        compose.onNodeWithText("33%").assertDoesNotExist()
        compose.onNodeWithText("+8 pts").assertDoesNotExist()
        // The substance stays: the counts are facts, and only the CLAIM is
        // withheld. A card that hid everything would be a worse answer than
        // one that over-claimed.
        compose.onNodeWithText("2 of 6 in 30 days").assertIsDisplayed()
    }

    @Test
    fun `the quotes panel does print a rate it can stand behind`() {
        // The other half of the pairing, without which the test above passes
        // just as well on a card that never shows a rate at all.
        compose.setContent {
            LoonextTheme {
                PipelineCard(
                    onOpenConversation = {},
                    report = PipelineReportResponse(
                        current = PipelineReport(quoted = 12, won = 4, lost = 2, open = 6),
                        previous = PipelineReport(quoted = 8, won = 2, lost = 2, open = 4),
                        win_rate = 67,
                        previous_win_rate = 50,
                        insight = "You win 67% of the quotes that get an answer.",
                    ),
                )
            }
        }

        compose.onNodeWithText("You win 67% of the quotes that get an answer.").assertIsDisplayed()
    }

    @Test
    fun `the response time panel draws`() {
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    ResponseTimeCard(
                        report = ResponseTimeReport(
                            leads = 4,
                            answered = 2,
                            unanswered = 2,
                            median_seconds = 372.0,
                            p90_seconds = 1840.0,
                            business_hours = ResponseTimeSide(leads = 3, answered = 2, median_seconds = 240.0),
                            after_hours = ResponseTimeSide(leads = 1),
                            by_member = listOf(
                                ResponseTimeMember("u1", name = "Dana Sample", answered = 1, median_seconds = 240.0),
                                ResponseTimeMember("u2", name = "Jo Painter", answered = 1, median_seconds = 1500.0),
                            ),
                        ),
                        days = 30,
                        onWindow = {},
                        onOpenUnanswered = {},
                    )
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "response-time")
        assertTrue("response-time drew nothing", drewSomething(bitmap))
    }

    @Test
    fun `the satisfaction panel draws`() {
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    SatisfactionCard(
                        report = SatisfactionReport(
                            asked = 8,
                            answered = 5,
                            average = 4.6,
                            distribution = mapOf("5" to 3, "4" to 2),
                            poor = 0,
                            minimum_sample = 3,
                            by_member = listOf(
                                SatisfactionMember("u1", "Dana Sample", answered = 4, average = 4.8),
                                SatisfactionMember("u2", "Jo Painter", answered = 1),
                            ),
                        ),
                        days = 30,
                        onWindow = {},
                        onOpenTask = {},
                    )
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "satisfaction")
        assertTrue("satisfaction drew nothing", drewSomething(bitmap))
    }

    @Test
    // #238: the reader's font scale turned all the way up.
    //
    // `check-native-a11y.mjs` proves every size is expressed in `sp` so it
    // SCALES, and says outright that whether the layout survives 200% is
    // unverified because it "needs a device and a person". It needs neither:
    // Robolectric takes a font-scale qualifier, and the result is a picture.
    //
    // 200% is the number WCAG 1.4.4 names and the top of Android's own
    // accessibility slider. What it exposes is not small text — it is text that
    // no longer fits: a truncated count, a label clipped to its first word, two
    // lines colliding. None of that shows up in a source scan.
    //
    // Applied through `LocalDensity`, not a resource qualifier: font scale is
    // not one (`fontScale200` fails to parse), and `LocalDensity` is the exact
    // channel the OS setting travels down into Compose.
    @Config(sdk = [34])
    fun `the panels at 200 percent font scale`() {
        compose.setContent {
            LoonextTheme {
                CompositionLocalProvider(
                    LocalDensity provides Density(
                        density = LocalDensity.current.density,
                        fontScale = 2f,
                    ),
                ) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    LeadSourcesCard(
                        report = LeadSourceReport(
                            days = 30,
                            sources = listOf(
                                LeadSourceCount("s1", "Google", by_number = 6, by_person = 2, total = 8),
                                LeadSourceCount("s2", "Word of mouth", by_person = 5, total = 5),
                            ),
                            widget = 14,
                            unknown = 3,
                            total = 30,
                            coverage = 0.9,
                        ),
                        onSetUpSources = {},
                    )
                }
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "font-scale-200")
        assertTrue("font-scale-200 drew nothing", drewSomething(bitmap))
    }

    @Test
    // The DEVICE, not just the composable's width. A `.width(840.dp)` inside a
    // 320dp window is clipped by the window and renders a phone-sized picture
    // with the right-hand side missing — which is what the first attempt at
    // this produced, and it looked like a layout bug rather than a harness one.
    @Config(sdk = [34], qualifiers = "w840dp-h1280dp-xhdpi")
    fun `the panels at tablet width`() {
        // #556 asks whether a bottom bar still makes sense, and the same
        // question has a layout half: what these panels do when the window is
        // not a phone. Rendered at 840dp — an unfolded foldable or a tablet in
        // portrait — because the answer is a picture, not an opinion.
        compose.setContent {
            LoonextTheme {
                Column(
                    // The same cap the tab applies, so the picture is of the
                    // shipped layout rather than of a bare card in a wide box.
                    Modifier
                        .fillMaxWidth()
                        .wrapContentWidth(Alignment.CenterHorizontally)
                        .widthIn(max = 640.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    LeadSourcesCard(
                        report = LeadSourceReport(
                            days = 30,
                            sources = listOf(
                                LeadSourceCount("s1", "Google", by_number = 6, by_person = 2, total = 8),
                                LeadSourceCount("s2", "Word of mouth", by_person = 5, total = 5),
                            ),
                            unknown = 3,
                            total = 16,
                            coverage = 0.81,
                        ),
                        onSetUpSources = {},
                    )
                    PipelineCard(
                        onOpenConversation = {},
                        report = PipelineReportResponse(
                            current = PipelineReport(quoted = 12, won = 4, lost = 2, open = 6),
                            previous = PipelineReport(quoted = 8, won = 2, lost = 2, open = 4),
                            win_rate = 67,
                            previous_win_rate = 50,
                            insight = "You win 67% of the quotes that get an answer. "
                                + "6 quotes are still waiting on one.",
                        ),
                    )
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "tablet-840dp")
        assertTrue("tablet-840dp drew nothing", drewSomething(bitmap))
    }

    @Test
    @Config(sdk = [34], qualifiers = "w411dp-h891dp-night")
    fun `the panels in dark`() {
        /*
         * #556 — every screenshot this repository had ever taken was in LIGHT.
         *
         * That is not a small gap. It is exactly why the nav capsule shipped
         * invisible on the dark canvas: `BrandColor.Ink` at 0x1A1A1A on a
         * 0x151515 ground, five parts in 255, and nothing had ever drawn it to
         * look. The dashboard panels are the surfaces #540 and #556 both care
         * about most and no one had seen them in the other theme either.
         *
         * All four in one picture, because what goes wrong in dark goes wrong
         * BETWEEN elements — a card that stops separating from the canvas, a
         * ring that stops reading against its fill — and those are visible in a
         * column and invisible in four separate crops.
         */
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    LeadSourcesCard(
                        report = LeadSourceReport(
                            days = 30,
                            sources = listOf(
                                LeadSourceCount("s1", "Google", by_number = 6, by_person = 2, total = 8),
                                LeadSourceCount("s2", "Word of mouth", by_person = 5, total = 5),
                            ),
                            unknown = 3,
                            total = 16,
                            coverage = 0.81,
                        ),
                        onSetUpSources = {},
                    )
                    ResponseTimeCard(
                        report = ResponseTimeReport(
                            leads = 4,
                            answered = 2,
                            unanswered = 2,
                            median_seconds = 372.0,
                            p90_seconds = 1840.0,
                        ),
                        days = 30,
                        onWindow = {},
                        onOpenUnanswered = {},
                    )
                    SatisfactionCard(
                        report = SatisfactionReport(
                            asked = 8,
                            answered = 5,
                            average = 4.6,
                            distribution = mapOf("5" to 3, "4" to 2),
                            poor = 0,
                            minimum_sample = 3,
                        ),
                        days = 30,
                        onWindow = {},
                        onOpenTask = {},
                    )
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, "panels-dark")
        assertTrue("panels-dark drew nothing", drewSomething(bitmap))
    }

    /** Compose the panel, write the picture, and report whether anything landed. */
    private fun drawPanel(name: String, report: LeadSourceReport): Boolean {
        compose.setContent {
            LoonextTheme {
                Column(
                    Modifier
                        .width(360.dp)
                        .background(MaterialTheme.colorScheme.background)
                        .padding(16.dp),
                ) {
                    LeadSourcesCard(report = report, onSetUpSources = {})
                }
            }
        }
        compose.waitForIdle()
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        writePng(bitmap, name)
        return drewSomething(bitmap)
    }

    /**
     * Is there more than one colour on this canvas?
     *
     * A surface that failed to measure still fills its background, so "the
     * bitmap exists" proves nothing. Two distinct pixels is the cheapest honest
     * proof that a mark was actually painted.
     */
    private fun drewSomething(bitmap: Bitmap): Boolean {
        val first = bitmap.getPixel(0, 0)
        for (x in 0 until bitmap.width step 3) {
            for (y in 0 until bitmap.height step 3) {
                if (bitmap.getPixel(x, y) != first) return true
            }
        }
        return false
    }

    /**
     * Where the picture goes.
     *
     * Under `build/` rather than into the repository: this is an artifact to
     * LOOK at, not a fixture to diff, and a committed PNG would be a golden by
     * accident the first time somebody ran `git status` after a font bump.
     */
    private fun writePng(bitmap: Bitmap, name: String) {
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
    }
}
