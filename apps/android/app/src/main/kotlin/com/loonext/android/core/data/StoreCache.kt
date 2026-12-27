package com.loonext.android.core.data

import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Process-lifetime render cache (#176). One entry per screen-level query,
 * keyed by [CacheKeys]. Screens render whatever is here INSTANTLY and only
 * revalidate in the background, so the sole spinner the app can ever show is
 * the true first fetch of a key in this process. Keys embed the companyId, so
 * tenants can never read each other's entries; [clear] runs on sign-out so a
 * signed-out account's data does not outlive its session in memory.
 */
class StoreCache {
    private val entries = ConcurrentHashMap<String, MutableStateFlow<Any?>>()

    @Suppress("UNCHECKED_CAST")
    fun <T> flowOf(key: String): MutableStateFlow<T?> =
        entries.getOrPut(key) { MutableStateFlow(null) } as MutableStateFlow<T?>

    fun <T : Any> put(key: String, value: T) {
        flowOf<T>(key).value = value
    }

    fun clear() = entries.clear()
}

/**
 * Every cache key in one place so the shell warmer and the screens can never
 * drift apart. A key must include EVERY parameter that changes the response;
 * the zero-argument-beyond-companyId forms below are exactly what the warmer
 * prefetches at shell mount.
 */
object CacheKeys {
    fun forYou(companyId: String, lineId: String? = null) =
        if (lineId == null) "forYou/$companyId" else "forYou/$companyId/$lineId"
    /** One person's invites to other workspaces, whichever one is open. */
    const val MY_INVITES = "myInvites"

    fun scheduleDecisions(companyId: String) = "scheduleDecisions/$companyId"
    /** #342: spam marks that do not look like spam. */
    fun spamReview(companyId: String) = "spamReview/$companyId"
    fun recentCalls(companyId: String) = "recentCalls/$companyId"
    fun unreadNotifications(companyId: String) = "unreadNotifications/$companyId"
    fun inbox(companyId: String, filterKey: String = "default") = "inbox/$companyId/$filterKey"
    fun inboxMembers(companyId: String) = "inboxMembers/$companyId"
    fun inboxTags(companyId: String) = "inboxTags/$companyId"
    fun tasks(companyId: String, filterKey: String = "default") = "tasks/$companyId/$filterKey"
    fun contacts(companyId: String, query: String = "", sort: String = "name") =
        "contacts/$companyId/q=$query/sort=$sort"
    fun contact(companyId: String, contactId: String) = "contact/$companyId/$contactId"
    fun contactCalls(companyId: String, contactId: String) = "contactCalls/$companyId/$contactId"
    fun calls(companyId: String, filterKey: String = "default") = "calls/$companyId/$filterKey"

    /** #735: the Trash list, first page plus any older pages loaded. */
    fun trash(companyId: String) = "trash/$companyId"

    /** #734: one call's own page, by carrier session id. */
    /** #725: 30-day call counts per reason, one read for every settings note. */
    fun callEffects(companyId: String) = "callEffects/$companyId"

    /** #749: who chose each attributed setting that is off its default. */
    fun settingChoices(companyId: String) = "settingChoices/$companyId"

    fun call(companyId: String, sessionId: String) = "call/$companyId/$sessionId"
    fun voicemail(companyId: String) = "voicemail/$companyId"
    fun thread(companyId: String, conversationId: String) = "thread/$companyId/$conversationId"
    /** By conversation, or by contact for all of a customer's. */
    fun gallery(companyId: String, scopeId: String) = "gallery/$companyId/$scopeId"
    fun notifications(companyId: String) = "notifications/$companyId"
    fun task(companyId: String, taskId: String) = "task/$companyId/$taskId"
    /** D277: the times a task's customer can pick from. */
    fun visitOffers(companyId: String, taskId: String) = "visitOffers/$companyId/$taskId"
    fun everyVisitOffer(companyId: String) = "visitOffers/$companyId"
    fun settingsHome(companyId: String) = "settingsHome/$companyId"
    fun usage(companyId: String) = "usage/$companyId"
    /**
     * #239 response time, keyed by window. Keyed rather than shared so switching
     * 7/30/90 days cannot show the previous window's number under the new
     * label — a stale median beside a fresh window is a number the crew would
     * reasonably believe.
     */
    fun responseTime(companyId: String, days: Int) = "responseTime/$companyId/$days"

    /** #313: keyed like its neighbour, so a window switch is its own read. */
    fun satisfaction(companyId: String, days: Int) = "satisfaction/$companyId/$days"
    /** #354: the pipeline report, keyed like its neighbour. */
    fun pipeline(companyId: String, days: Int) = "pipeline/$companyId/$days"

    fun leadSources(companyId: String, days: Int) = "lead-sources/$companyId/$days"

    /**
     * #288: whether this crew has earned the referral ask. Unwindowed — the
     * server decides the windows, and a client key that pretended otherwise
     * would cache two answers to one question.
     */
    fun referralMoment(companyId: String) = "referral-moment/$companyId"

    /** #288: the link itself, read only once somebody asks for it. */
    fun referrals(companyId: String) = "referrals/$companyId"
    fun team(companyId: String) = "team/$companyId"
    fun numbers(companyId: String) = "numbers/$companyId"
    fun billing(companyId: String) = "billing/$companyId"
    fun workspace(companyId: String) = "workspace/$companyId"
    fun calling(companyId: String) = "calling/$companyId"
    fun aiSettings(companyId: String) = "aiSettings/$companyId"

    /**
     * #236 signed-in devices. Keyed on the company only so the crew half can
     * share the entry; the self half is company-exempt server-side but the
     * two are fetched and painted together.
     */
    fun devices(companyId: String) = "devices/$companyId"

    /**
     * #314 two-factor state. Keyed on the USER, not the company: a factor
     * belongs to the person and follows them into every workspace.
     */
    fun mfa(userId: String) = "mfa/$userId"

    /**
     * #224 the connected Stripe account. ONE entry per company, deliberately
     * shared between the settings card and every open thread: the read costs a
     * live Stripe call on the server, and the composer has to ask "may we take a
     * card?" on every conversation somebody opens. Keying it per thread would
     * bill a Stripe round trip for scrolling the inbox.
     */
    fun payoutAccount(companyId: String) = "payoutAccount/$companyId"

    /**
     * #224 one thread's asks. Keyed per conversation because that is what the
     * route is scoped to, and because two threads' money must never share a
     * strip.
     */
    fun paymentRequests(companyId: String, conversationId: String) =
        "paymentRequests/$companyId/$conversationId"

    /** D259: what customers still owe, across the workspace. */
    fun moneyOwed(companyId: String) = "payments/owed/$companyId"

    /** #287 — money asked for and not yet answered, across the workspace. */
    fun outstandingQuotes(companyId: String) = "quotes/outstanding-page/$companyId"

    /** #287 — the quotes on one thread. */
    fun quotes(companyId: String, conversationId: String) =
        "quotes/$companyId/$conversationId"
}
