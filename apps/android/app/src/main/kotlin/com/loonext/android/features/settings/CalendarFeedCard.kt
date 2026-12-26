package com.loonext.android.features.settings

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.Capability
import com.loonext.android.core.model.MemberRole
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.announcesChanges
import com.loonext.android.ui.common.rememberHaptics
import com.loonext.android.ui.common.timedText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** Your scheduled tasks in your own calendar, through a private link. */
@Composable
fun CalendarFeedCard(scope: SettingsScope) {
    // The server refuses this role, so it is not offered and nothing is asked.
    if (!MemberRole.has(scope.role, Capability.CONVERSATIONS_READ)) return

    val locale = LocalAppLocale.current
    var refreshKey by remember { mutableIntStateOf(0) }
    var state by remember { mutableStateOf<LoadState<CalendarFeedStatus>>(LoadState.Loading) }

    // Not cached: "last checked" moves every few minutes, and an old one would be wrong.
    LaunchedEffect(scope.companyId, refreshKey) {
        try {
            state = LoadState.Ready(scope.repo.calendarFeed(scope.companyId))
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            if (state is LoadState.Ready) scope.showMessage(cause.userMessage(locale))
            else state = LoadState.Failed(cause.userMessage(locale))
        }
    }

    SettingsCard(title = t("calendarFeed.sectionTitle"), anchor = "calendar") {
        when (val current = state) {
            is LoadState.Loading -> ItemRow(t("calendarFeed.linkTitle"))
            is LoadState.Failed -> LoadError(
                current.message,
                onRetry = { refreshKey++ },
                variant = LoadErrorVariant.Inline,
            )

            is LoadState.Ready -> CalendarFeedBody(scope, current.value) { refreshKey++ }
        }
    }
}

/** One at a time: the sheet closes before a question opens. */
private enum class CalendarView { Link, NewLink, TurnOff }

@Composable
private fun CalendarFeedBody(
    scope: SettingsScope,
    status: CalendarFeedStatus,
    onChanged: () -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    val haptics = rememberHaptics()

    // The server gives the link once and can't show it again.
    var link by remember { mutableStateOf<String?>(null) }
    var view by remember { mutableStateOf<CalendarView?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun run(change: suspend () -> Unit) {
        busy = true
        error = null
        coroutines.launch {
            try {
                change()
                onChanged()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                error = cause.userMessage(locale)
            } finally {
                busy = false
            }
        }
    }

    fun create() = run {
        link = scope.repo.createCalendarFeed(scope.companyId).url
        view = CalendarView.Link
        haptics.confirm()
    }

    fun turnOff() = run {
        scope.repo.revokeCalendarFeed(scope.companyId)
        link = null
        view = null
        haptics.reject()
    }

    fun show(next: CalendarView) {
        error = null
        view = next
    }

    val isOn = link != null || status.active
    ItemRow(
        title = t("calendarFeed.linkTitle"),
        value = t(if (isOn) "account.on" else "account.off"),
        onOpen = { show(CalendarView.Link) },
    )

    when (view) {
        CalendarView.Link -> LinkSheet(
            link = link,
            status = status,
            http = scope.graph.http,
            busy = busy,
            error = error,
            onCreate = ::create,
            onAsk = ::show,
            onDismiss = { view = null },
        )

        CalendarView.NewLink -> ConfirmDialog(
            title = t("calendarFeed.rotateTitle"),
            body = t("calendarFeed.rotateBody"),
            confirmLabel = t("calendarFeed.rotate"),
            pending = busy,
            error = error,
            onDismiss = { view = null },
            onConfirm = ::create,
        )

        CalendarView.TurnOff -> ConfirmDialog(
            title = t("calendarFeed.revokeTitle"),
            body = t("calendarFeed.revokeBody"),
            confirmLabel = t("calendarFeed.revoke"),
            destructive = true,
            pending = busy,
            error = error,
            onDismiss = { view = null },
            onConfirm = ::turnOff,
        )

        null -> Unit
    }
}

/** The link and what can be done with it. [link] is only known right after it was made. */
@Composable
private fun LinkSheet(
    link: String?,
    status: CalendarFeedStatus,
    http: OkHttpClient,
    busy: Boolean,
    error: String?,
    onCreate: () -> Unit,
    onAsk: (CalendarView) -> Unit,
    onDismiss: () -> Unit,
) {
    val body = when {
        link != null -> plain(t("calendarFeed.onComputer"))
        status.active -> timedText(LocalAppLocale.current) { time ->
            status.last_read_at
                ?.let { t("calendarFeed.lastRead", "when" to time(it)) }
                ?: t("calendarFeed.neverRead")
        }
        else -> plain(t("calendarFeed.sectionDescription"))
    }
    SettingSheet(t("calendarFeed.linkTitle"), body, onDismiss) {
        when {
            link != null -> {
                NewCalendarLink(link, http)
                Spacer(Modifier.height(8.dp))
            }

            status.active -> {
                ItemRow(t("calendarFeed.rotate"), onOpen = { onAsk(CalendarView.NewLink) })
                RowDivider()
            }

            else -> {
                Button(onClick = onCreate, enabled = !busy) { Text(t("calendarFeed.create")) }
                InlineError(error, Modifier.announcesChanges())
                return@SettingSheet
            }
        }
        ItemRow(t("calendarFeed.revoke"), onOpen = { onAsk(CalendarView.TurnOff) })
    }
}

private sealed interface LinkAnswer {
    data object Working : LinkAnswer

    /** Something answered, but not with a calendar. */
    data class Broken(val status: Int) : LinkAnswer
    data object Unreachable : LinkAnswer
}

/** Opens a new link once, so one that doesn't work is noticed here and not in an empty calendar. */
private suspend fun checkCalendarLink(http: OkHttpClient, link: String): LinkAnswer = withContext(Dispatchers.IO) {
    try {
        http.newCall(Request.Builder().url(link).build()).execute().use { response ->
            val isCalendar = response.body.string().startsWith("BEGIN:VCALENDAR")
            if (response.code == 200 && isCalendar) LinkAnswer.Working else LinkAnswer.Broken(response.code)
        }
    } catch (_: Exception) {
        LinkAnswer.Unreachable
    }
}

/** What to do with a link that was just made. */
@Composable
private fun NewCalendarLink(link: String, http: OkHttpClient) {
    val context = LocalContext.current
    val clipLabel = t("calendarFeed.sectionTitle")
    val sendTitle = t("calendarFeed.sendToComputer")
    var copied by remember(link) { mutableStateOf(false) }

    ButtonFlow {
        Button(onClick = { shareText(context, googleCalendarAddress(link), sendTitle) }) {
            Text(sendTitle)
        }
        SecondaryButton(
            onClick = {
                copyToClipboard(context, clipLabel, link)
                copied = true
            },
        ) { Text(t(if (copied) "calendarFeed.copied" else "calendarFeed.copy")) }
    }
    Spacer(Modifier.height(8.dp))
    ReadOnlyLine(t("calendarFeed.linkPrivate"))
    LinkTrouble(link, http)
}

/** Says when a new link does not work, and nothing when it does. */
@Composable
private fun LinkTrouble(link: String, http: OkHttpClient) {
    var answer by remember { mutableStateOf<LinkAnswer>(LinkAnswer.Working) }
    var checks by remember { mutableIntStateOf(0) }
    var checking by remember { mutableStateOf(false) }

    LaunchedEffect(link, checks) {
        checking = true
        answer = checkCalendarLink(http, link)
        checking = false
    }

    val trouble = when (val current = answer) {
        LinkAnswer.Working -> return
        is LinkAnswer.Broken -> t("calendarFeed.linkBroken", "status" to current.status.toString())
        LinkAnswer.Unreachable -> t("calendarFeed.linkUnreachable")
    }
    InlineError(trouble, Modifier.announcesChanges())
    SecondaryButton(onClick = { checks++ }, enabled = !checking, compact = true) {
        Text(t("calendarFeed.linkCheckAgain"))
    }
}

/** The page that adds the calendar to Google Calendar, which works only on a computer. */
internal fun googleCalendarAddress(feedLink: String): String {
    val webcal = feedLink.replaceFirst(Regex("^https?:"), "webcal:")
    return "https://www.google.com/calendar/render?cid=${Uri.encode(webcal)}"
}

private fun shareText(context: Context, text: String, title: String) {
    val send = Intent(Intent.ACTION_SEND)
        .setType("text/plain")
        .putExtra(Intent.EXTRA_TEXT, text)
    // A phone with no app that accepts text has nothing to open.
    runCatching { context.startActivity(Intent.createChooser(send, title)) }
}
