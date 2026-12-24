package com.loonext.android.features.shell

import androidx.compose.runtime.compositionLocalOf

// Messages and Calls share the Conversations page. Contacts opens through More.
val SHELL_PAGE_TABS: List<ShellTab> = listOf(
    ShellTab.ForYou,
    ShellTab.Inbox,
    ShellTab.Tasks,
    ShellTab.Lou,
)

/** The pager page for a tab, or null for surfaces outside the pager. */
fun shellPageForTab(tab: ShellTab): Int? =
    SHELL_PAGE_TABS.indexOf(if (tab == ShellTab.Calls) ShellTab.Inbox else tab).takeIf { it >= 0 }

/** The tab a pager page renders; out-of-range pages clamp to the edges. */
fun shellTabForPage(page: Int): ShellTab =
    SHELL_PAGE_TABS[page.coerceIn(0, SHELL_PAGE_TABS.lastIndex)]

/**
 * Which two nav slots the active-circle indicator is between, and how far
 * across it is. Input is the pager's continuous position: [currentPage] plus
 * [offsetFraction] (PagerState.currentPageOffsetFraction, -0.5..0.5 around
 * the current page; a positive offset moves toward the NEXT page). At either
 * end the blend degenerates to a single anchor with fraction 0 so an
 * overscroll can never aim the circle off the pill.
 */
data class IndicatorBlend(val fromPage: Int, val toPage: Int, val fraction: Float)

fun shellIndicatorBlend(
    currentPage: Int,
    offsetFraction: Float,
    pageCount: Int,
): IndicatorBlend {
    if (pageCount <= 0) return IndicatorBlend(0, 0, 0f)
    val last = pageCount - 1
    val from = currentPage.coerceIn(0, last)
    val to = if (offsetFraction >= 0f) {
        (from + 1).coerceAtMost(last)
    } else {
        (from - 1).coerceAtLeast(0)
    }
    if (to == from) return IndicatorBlend(from, to, 0f)
    return IndicatorBlend(from, to, kotlin.math.abs(offsetFraction).coerceIn(0f, 1f))
}

/** Linear blend between two slot centers by [fraction] (0 = from, 1 = to). */
fun shellIndicatorCenter(fromCenter: Float, toCenter: Float, fraction: Float): Float =
    fromCenter + (toCenter - fromCenter) * fraction

/**
 * Whether this composition is the shell pager's SETTLED page (#203). Pages
 * kept composed off-screen (beyondViewportPageCount) must gate global
 * side-channels on this, such as the Inbox search's BackHandler, which would
 * otherwise intercept the back button while another tab is showing. Defaults
 * to true so surfaces hosted outside the pager (routes, Contacts) behave as
 * if visible.
 */
val LocalShellPageActive = compositionLocalOf { true }
