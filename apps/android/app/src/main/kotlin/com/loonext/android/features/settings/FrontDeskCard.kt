package com.loonext.android.features.settings

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.AskedQuestion
import com.loonext.android.core.model.CompanyView
import com.loonext.android.features.tasks.TaskNotice
import com.loonext.android.ui.common.ActionMenu
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.LineAction
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.rememberDebouncedTextSave
import com.loonext.android.ui.common.userMessage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject

private const val MAX_QUESTIONS = 3
private const val OWN_QUESTION = "other"

/** What a question can be about, and what it is called here. */
private val QUESTION_KINDS = linkedMapOf(
    "address" to "settings.frontDeskAddress",
    "photo" to "settings.frontDeskPhoto",
    "name" to "settings.frontDeskName",
    OWN_QUESTION to "settings.frontDeskOther",
)

/** What would be asked. A question with no words yet is left out. */
internal fun writtenQuestions(questions: List<AskedQuestion>): List<AskedQuestion> =
    questions.map { it.copy(text = it.text.trim()) }.filter { it.text.isNotEmpty() }

/** What can still be added: each kind once, and the owner's own as often as there is room. */
internal fun addableQuestions(questions: List<AskedQuestion>): List<String> = when {
    questions.size >= MAX_QUESTIONS -> emptyList()
    else -> QUESTION_KINDS.keys.filter { kind -> kind == OWN_QUESTION || questions.none { it.kind == kind } }
}

/** Whether somebody new is asked what the crew needs to know, and in which words (D301). */
@Composable
internal fun FrontDeskCard(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    CompanySwitchCard(
        anchor = "front-desk",
        scope = scope,
        settingKey = "front_desk_enabled",
        saved = company.front_desk_enabled,
        onByDefault = false,
        label = t("settings.frontDeskLabel"),
        supporting = t("settings.frontDeskBody"),
        onCompanyUpdated = onCompanyUpdated,
        summary = company.front_desk_effective_questions.joinToString(" ") { it.text },
    ) { on ->
        if (on) QuestionsForm(scope, company, onCompanyUpdated)
    }
}

/** Up to three questions, saved as they are typed. */
@Composable
private fun QuestionsForm(
    scope: SettingsScope,
    company: CompanyView,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val locale = LocalAppLocale.current
    val canEdit = SettingsRoleGate.canEditWorkspace(scope.role)
    val saved = company.front_desk_effective_questions
    var draft by remember(scope.companyId) { mutableStateOf(saved) }
    // Null until something is changed, then whether it went through.
    var isSaved by remember { mutableStateOf<Boolean?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var isAdding by remember { mutableStateOf(false) }
    KeepsCardOpen(error != null)
    val lost = t("contactsTasks.saveFailed")

    val autosave = rememberDebouncedTextSave(
        scope.companyId,
        scope.graph.appScope,
        Json.encodeToString(saved),
        onLost = { scope.graph.taskNotices.tryEmit(TaskNotice(lost)) },
    ) { questions, _ ->
        isSaved = false
        try {
            val patch = buildJsonObject { put("front_desk_questions", Json.parseToJsonElement(questions)) }
            val updated = scope.repo.updateCompany(scope.companyId, patch)
            error = null
            isSaved = true
            onCompanyUpdated(updated)
            true
        } catch (cause: Exception) {
            isSaved = null
            error = cause.userMessage(locale)
            false
        }
    }
    LaunchedEffect(saved, autosave) {
        val accepted = autosave.acceptServerValue(Json.encodeToString(saved))
        // A question that is still being written stays.
        if (accepted && saved != writtenQuestions(draft)) draft = saved
    }

    fun change(next: List<AskedQuestion>) {
        draft = next
        isSaved = null
        error = null
        val written = writtenQuestions(next)
        if (written.isNotEmpty()) autosave.schedule(Json.encodeToString(written))
    }

    draft.forEachIndexed { index, question ->
        val label = QUESTION_KINDS[question.kind]?.let { t(it) }.orEmpty()
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = question.text,
                onValueChange = { text ->
                    change(draft.mapIndexed { at, it -> if (at == index) it.copy(text = text.replace('\n', ' ')) else it })
                },
                modifier = Modifier.weight(1f).onFocusChanged {
                    if (it.isFocused) return@onFocusChanged
                    autosave.flush()
                    val words = company.front_desk_default_texts[question.kind].orEmpty()
                    if (question.text.isBlank() && words.isNotEmpty()) {
                        change(draft.mapIndexed { at, other -> if (at == index) other.copy(text = words) else other })
                    }
                },
                enabled = canEdit,
                label = { Text(label) },
            )
            if (canEdit && draft.size > 1) {
                IconButton(
                    onClick = {
                        change(draft.filterIndexed { at, _ -> at != index })
                        autosave.flush()
                    },
                ) {
                    Icon(
                        Icons.Outlined.Close,
                        contentDescription = t("settings.frontDeskRemove", "question" to question.text.ifBlank { label }),
                    )
                }
            }
        }
    }
    InlineError(error)
    val addable = addableQuestions(draft)
    if (canEdit && addable.isNotEmpty()) {
        Box(Modifier.padding(vertical = 4.dp)) {
            SecondaryButton(onClick = { isAdding = true }) { Text(t("settings.frontDeskAdd")) }
            ActionMenu(
                expanded = isAdding,
                onDismiss = { isAdding = false },
                actions = addable.map { kind ->
                    LineAction(t(QUESTION_KINDS.getValue(kind))) {
                        change(draft + AskedQuestion(kind, company.front_desk_default_texts[kind].orEmpty()))
                    }
                },
            )
        }
    }
    val status = when (isSaved) {
        false -> t("common.saving")
        true -> t("common.saved")
        null -> null
    }
    ReadOnlyLine(
        listOfNotNull(t("settings.frontDeskAfter", "thanks" to company.front_desk_thanks.orEmpty()), status).joinToString(" "),
        Modifier.padding(top = 4.dp),
    )
}
