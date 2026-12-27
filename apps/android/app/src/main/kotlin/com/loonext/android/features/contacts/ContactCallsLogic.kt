package com.loonext.android.features.contacts

import com.loonext.android.core.model.Call
import com.loonext.android.core.model.Page

/** The pages of one customer's calls. How a row reads is the calls list's own (features/calls/CallsLogic.kt). */

/**
 * The cached per-contact call aggregate (#176): the ACCUMULATED pages plus the
 * cursor to fetch more, so reopening the contact restores everything the user
 * had loaded. Keyed by [com.loonext.android.core.data.CacheKeys.contactCalls].
 */
internal data class ContactCallsLog(
    val calls: List<Call>,
    val nextCursor: String?,
)

/**
 * First-page fetch merged with the already-cached deeper tail: the fresh first
 * page wins, then the older accumulated tail is kept (deduped by id), so a
 * silent revalidate never collapses what the user paged to. Source semantics:
 * features/calls/CallsScreen.kt fetchCallsLog.
 */
internal fun mergeContactCallsFirstPage(
    cached: ContactCallsLog?,
    page: Page<Call>,
): ContactCallsLog {
    if (cached == null || cached.calls.size <= page.data.size) {
        return ContactCallsLog(page.data, page.next_cursor)
    }
    val fresh = page.data.map { it.id }.toSet()
    return ContactCallsLog(
        page.data + cached.calls.filter { it.id !in fresh },
        cached.nextCursor,
    )
}

/** "Show more" append: dedupe by id, adopt the new page's cursor. */
internal fun appendContactCallsPage(
    base: ContactCallsLog,
    page: Page<Call>,
): ContactCallsLog {
    val seen = base.calls.map { it.id }.toSet()
    return ContactCallsLog(
        base.calls + page.data.filter { it.id !in seen },
        page.next_cursor,
    )
}
