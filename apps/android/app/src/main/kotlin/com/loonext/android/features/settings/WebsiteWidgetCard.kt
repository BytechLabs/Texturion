package com.loonext.android.features.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.MessageLocale
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.push.APP_ORIGIN
import com.loonext.android.ui.common.CenteredLoading
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.InlineError
import com.loonext.android.ui.common.ItemRow
import com.loonext.android.ui.common.LoadError
import com.loonext.android.ui.common.LoadErrorVariant
import com.loonext.android.ui.common.SecondaryButton
import com.loonext.android.ui.common.SelectField
import com.loonext.android.ui.common.SelectOption
import com.loonext.android.ui.common.choicesBesideDefault
import com.loonext.android.ui.common.formatPhone
import com.loonext.android.ui.common.rememberSaves
import com.loonext.android.ui.common.shareText
import com.loonext.android.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private enum class WidgetPanel { Code, Replace }

/**
 * #232: the line of code an owner pastes into their own website, behind one row. The key is asked
 * for when the row is opened: it is a credential, not something the page needs.
 */
@Composable
internal fun WebsiteWidgetRow(
    scope: SettingsScope,
    company: CompanyView,
    numbers: List<PhoneNumberSummary>,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val locale = LocalAppLocale.current
    val coroutines = rememberCoroutineScope()
    var opened by remember { mutableStateOf<WidgetPanel?>(null) }
    var key by remember { mutableStateOf<String?>(null) }

    SettingsRowAnchor("website-widget") {
        ItemRow(t("settings.widgetTitle"), onOpen = { opened = WidgetPanel.Code })
    }
    when (opened) {
        null -> Unit
        WidgetPanel.Code -> SettingSheet(t("settings.widgetTitle"), onDismiss = { opened = null }) {
            WidgetCode(scope, company, key, onLoaded = { key = it })
            WidgetLine(scope, company, numbers, onCompanyUpdated)
            // The one that breaks the old code stands away from the harmless ones.
            if (key != null) {
                SecondaryButton(
                    onClick = { opened = WidgetPanel.Replace },
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 24.dp),
                ) { Text(t("settings.widgetRotate")) }
            }
        }
        // Every site that carries the old code loses its button, so it asks first.
        WidgetPanel.Replace -> {
            var isPending by remember { mutableStateOf(false) }
            var error by remember { mutableStateOf<String?>(null) }
            ConfirmDialog(
                title = t("settings.widgetRotate"),
                body = t("settings.widgetRotateWarning"),
                confirmLabel = t("settings.widgetRotateConfirm"),
                destructive = true,
                pending = isPending,
                error = error,
                onDismiss = { opened = WidgetPanel.Code },
                onConfirm = {
                    isPending = true
                    error = null
                    coroutines.launch {
                        try {
                            key = scope.repo.rotateWidgetKey(scope.companyId).widget_key
                            opened = WidgetPanel.Code
                        } catch (cause: CancellationException) {
                            throw cause
                        } catch (cause: Exception) {
                            error = cause.userMessage(locale)
                        } finally {
                            isPending = false
                        }
                    }
                },
            )
        }
    }
}

@Composable
private fun WidgetCode(
    scope: SettingsScope,
    company: CompanyView,
    key: String?,
    onLoaded: (String) -> Unit,
) {
    val locale = LocalAppLocale.current
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        if (key != null) return@LaunchedEffect
        try {
            onLoaded(scope.repo.widgetKey(scope.companyId).widget_key)
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            error = cause.userMessage(locale)
        }
    }
    if (key == null) {
        val failure = error
        if (failure == null) {
            CenteredLoading(Modifier.fillMaxWidth().height(160.dp))
        } else {
            LoadError(
                failure,
                onRetry = {
                    error = null
                    attempt++
                },
                variant = LoadErrorVariant.Inline,
            )
        }
        return
    }
    val snippet = widgetSnippet(key, company.locale, company.widget_color, company.widget_side)
    // To whoever looks after the website, which is seldom the person holding this phone.
    val message = listOf(t("settings.widgetEmailAsk"), snippet, t("settings.widgetEmailWhy")).joinToString("\n\n")
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var isCopied by remember(snippet) { mutableStateOf(false) }
    Text(t("settings.widgetPaste"), style = MaterialTheme.typography.bodyMedium)
    Text(
        snippet,
        style = MaterialTheme.typography.bodySmall,
        fontFamily = FontFamily.Monospace,
        modifier = Modifier
            .padding(vertical = 12.dp)
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceContainerHigh, MaterialTheme.shapes.medium)
            .padding(12.dp),
    )
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = {
            clipboard.setText(AnnotatedString(snippet))
            isCopied = true
        }) { Text(t(if (isCopied) "settings.widgetCopied" else "settings.widgetCopy")) }
        SecondaryButton(onClick = { context.shareText(message) }) { Text(t("settings.widgetShare")) }
    }
}

/** Which number website messages land on. Not a question for a workspace with one. */
@Composable
private fun WidgetLine(
    scope: SettingsScope,
    company: CompanyView,
    numbers: List<PhoneNumberSummary>,
    onCompanyUpdated: (CompanyView) -> Unit,
) {
    val locale = LocalAppLocale.current
    val saves = rememberSaves(scope.graph)
    var isSaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val routable = numbers.filter { it.status == NumberStatus.ACTIVE && !it.number_e164.isNullOrBlank() }
    if (routable.size < 2) return
    // The server's default is the oldest active number, and the list arrives oldest first.
    val first = routable.first()
    val others = choicesBesideDefault(routable.map { it.id }, first.id, company.widget_number_id)
        .mapNotNull { id -> routable.firstOrNull { it.id == id } }

    Spacer(Modifier.height(16.dp))
    LabelAndHint(t("settings.widgetLineLabel"))
    SelectField<String?>(
        options = listOf(
            SelectOption<String?>(
                null,
                t("settings.widgetLineDefaultNamed", "number" to formatPhone(first.number_e164)),
                copyValue = first.number_e164,
            ),
        ) + others.map { SelectOption<String?>(it.id, formatPhone(it.number_e164), copyValue = it.number_e164) },
        selected = routable.firstOrNull { it.id == company.widget_number_id }?.id,
        enabled = !isSaving,
        label = t("settings.widgetLineLabel"),
        fillWidth = true,
        onSelect = { id ->
            isSaving = true
            error = null
            saves.launch {
                try {
                    // Null is a real answer here: back to the oldest active number.
                    val body = buildJsonObject { put("widget_number_id", id) }
                    onCompanyUpdated(scope.repo.updateCompany(scope.companyId, body))
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    saves.say(cause.userMessage(locale)) { error = it }
                } finally {
                    isSaving = false
                }
            }
        },
    )
    InlineError(error)
}

/**
 * The one line an owner pastes into their own website.
 *
 * Hand-port of `apps/web/src/lib/marketing/widget-snippet.ts`, INCLUDING the
 * part that looks like superstition: the closing tag is assembled from the tag
 * name rather than written out. Kotlin has no bundler that would embed this
 * source into a page, so the parser hazard that forced it on web cannot bite
 * here — but the two builders have to produce byte-identical markup, and the
 * cheapest way to keep them identical is to keep them the same shape. A future
 * edit lands on both or neither.
 *
 * The origin is the constant the push deep links already use: whatever host
 * this build talks to is the host serving widget.js.
 */
internal fun widgetSnippet(
    key: String,
    locale: String? = null,
    color: String? = null,
    side: String? = null,
): String {
    val tag = "script"
    // #228: the WORKSPACE's language, so the visitor reading the business's own
    // site gets the business's own language. widget.js is served raw to a
    // third-party page with no way to ask us anything before it paints, so this
    // has to arrive as an attribute. Emitted only for a non-default locale — an
    // English workspace's snippet stays the one line it always was.
    val lang = if (locale != null && locale != MessageLocale.EN) " data-lang=\"$locale\"" else ""
    val accent = if (color != null) " data-accent=\"$color\"" else ""
    val corner = if (side == "left") " data-side=\"left\"" else ""
    return "<$tag src=\"$APP_ORIGIN/widget.js\" data-key=\"$key\"$lang$accent$corner defer></$tag>"
}
