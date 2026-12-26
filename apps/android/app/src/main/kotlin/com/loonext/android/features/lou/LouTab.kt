package com.loonext.android.features.lou

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.loonext.android.AppGraph
import com.loonext.android.core.data.CacheKeys
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.ASK_LOU_QUESTION_MAX
import com.loonext.android.core.model.CompanyAiSettings
import com.loonext.android.core.model.LouSource
import com.loonext.android.core.model.MemberRole
import com.loonext.android.features.compose.AiOutcome
import com.loonext.android.features.compose.ComposerField
import com.loonext.android.ui.common.EmptyState
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LinkButton
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadState
import com.loonext.android.ui.common.PaperCard
import com.loonext.android.ui.common.PaperIconButton
import com.loonext.android.ui.common.RowDivider
import com.loonext.android.ui.common.ScreenTitle
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.TakeShellFoot
import com.loonext.android.ui.common.rememberCacheFirst
import com.loonext.android.ui.common.touchTarget
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val STARTERS = listOf("shell.louAskOwed", "shell.louAskTomorrow", "shell.louAskQuotes")
private val SIDE = 18.dp

/** Where a record behind an answer opens. */
internal class LouLinks(
    val conversation: (conversationId: String, messageId: String?) -> Unit,
    val task: (taskId: String) -> Unit,
    val contact: (contactId: String) -> Unit,
    val call: (sessionId: String) -> Unit,
) {
    /** What opening [source] does, or null when it has no place of its own. */
    fun opening(source: LouSource): (() -> Unit)? = when (source.kind) {
        "task" -> ({ task(source.id) })
        "contact" -> ({ contact(source.id) })
        "call" -> ({ call(source.id) })
        else -> source.conversation_id?.let { { conversation(it, source.message_id) } }
    }
}

/** Ask Lou about the workspace's own records. Nothing asked here is kept. */
@Composable
internal fun LouTab(
    graph: AppGraph,
    companyId: String,
    role: String?,
    links: LouLinks,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val talk = remember(graph, companyId) { LouTalk(graph, companyId) }
    val turns = talk.turns.collectAsState().value.orEmpty()
    var retry by remember(companyId) { mutableIntStateOf(0) }
    val settings = rememberCacheFirst(graph.storeCache, CacheKeys.aiSettings(companyId), retry) {
        graph.aiRepo.getAiSettings(companyId)
    }
    Column(modifier.fillMaxSize().padding(top = 12.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = SIDE),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            ScreenTitle(t("shell.navLou"), Modifier.weight(1f))
            if (turns.isNotEmpty()) LinkButton(onClick = talk::clear) { Text(t("shell.louAskClear")) }
            PaperIconButton(Icons.Outlined.Tune, t("shell.louSettings"), onClick = onOpenSettings)
        }
        when (settings) {
            is LoadState.Loading -> Unit
            is LoadState.Failed -> LoadError(settings.message, onRetry = { retry++ })
            is LoadState.Ready -> if (settings.value.ask_lou) {
                TakeShellFoot()
                Talk(turns, talk, Modifier.weight(1f)) { source ->
                    links.opening(source)?.let { open ->
                        {
                            graph.appScope.launch {
                                graph.aiRepo.reportAiOutcome(companyId, AiOutcome.FEATURE_ASK, AiOutcome.USED)
                            }
                            open()
                        }
                    }
                }
                AskField(isWaiting = turns.any { it.result == null }, onAsk = talk::ask)
            } else {
                AskingIsOff(canTurnOn = MemberRole.atLeast(role, MemberRole.ADMIN)) {
                    val on = settings.value.copy(ask_lou = true)
                    graph.storeCache.put(
                        CacheKeys.aiSettings(companyId),
                        graph.aiRepo.updateAiSettings(companyId, on.copy(business_description = null)),
                    )
                }
            }
        }
    }
}

@Composable
private fun Talk(
    turns: List<LouTurn>,
    talk: LouTalk,
    modifier: Modifier,
    opening: (LouSource) -> (() -> Unit)?,
) {
    if (turns.isEmpty()) {
        Column(
            modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = SIDE),
            verticalArrangement = Arrangement.Bottom,
        ) {
            PaperCard {
                Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                    STARTERS.forEachIndexed { index, key ->
                        val question = t(key)
                        if (index > 0) RowDivider()
                        ItemRow(question, onOpen = { talk.ask(question) })
                    }
                }
            }
        }
        return
    }
    val list = rememberLazyListState()
    // The question goes to the top, so its answer is read from the first word.
    LaunchedEffect(turns.last()) { list.animateScrollToItem(turns.lastIndex) }
    LazyColumn(
        modifier.fillMaxWidth().padding(top = 12.dp),
        state = list,
        verticalArrangement = Arrangement.spacedBy(28.dp),
    ) {
        itemsIndexed(turns, key = { _, turn -> turn.id }) { _, turn ->
            LouTurnItem(turn, onAskAgain = { talk.askAgain(turn) }, opening, Modifier.padding(horizontal = SIDE))
        }
    }
}

@Composable
private fun AskField(isWaiting: Boolean, onAsk: (String) -> Unit) {
    var draft by rememberSaveable { mutableStateOf("") }
    val question = draft.trim()
    val label = t("shell.louAskSend")
    val focus = LocalFocusManager.current
    Surface(
        shape = RoundedCornerShape(26.dp),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.padding(horizontal = SIDE, vertical = 12.dp),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 18.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            ComposerField(
                value = draft,
                onValueChange = { draft = it.take(ASK_LOU_QUESTION_MAX) },
                placeholder = t("shell.louAskField"),
                modifier = Modifier.weight(1f).semantics { contentDescription = label },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            FilledIconButton(
                onClick = {
                    onAsk(question)
                    draft = ""
                    // The keyboard would cover the answer.
                    focus.clearFocus()
                },
                enabled = question.isNotEmpty() && !isWaiting,
                modifier = Modifier.padding(start = 4.dp).touchTarget(),
            ) {
                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = label)
            }
        }
    }
}

@Composable
private fun AskingIsOff(canTurnOn: Boolean, turnOn: suspend () -> Unit) {
    val scope = rememberCoroutineScope()
    val locale = LocalAppLocale.current
    var isSaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    EmptyState(
        title = t("shell.louAskOff"),
        description = if (canTurnOn) null else t("shell.louAskOffHow"),
        action = if (!canTurnOn) {
            null
        } else {
            {
                SecondaryButton(
                    enabled = !isSaving,
                    onClick = {
                        isSaving = true
                        scope.launch {
                            try {
                                turnOn()
                            } catch (cause: CancellationException) {
                                throw cause
                            } catch (cause: Exception) {
                                error = cause.userMessage(locale)
                            } finally {
                                isSaving = false
                            }
                        }
                    },
                ) { Text(t("shell.louAskTurnOn")) }
                error?.let { InlineError(it) }
            }
        },
    )
}
