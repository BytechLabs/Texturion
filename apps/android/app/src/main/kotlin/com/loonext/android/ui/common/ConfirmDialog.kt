package com.loonext.android.ui.common

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.loonext.android.core.i18n.t

/** True while the app asks for a code: the dialog that led to it steps aside until then. */
val LocalAskingForCode = compositionLocalOf { false }

/**
 * #733: the one confirm dialog. Calm body copy, an outline Cancel and a filled
 * confirm that turns error-red when [destructive], an inline error, and a
 * pending state that disables both buttons. The web twin is
 * `apps/web/src/components/ui/confirm-dialog.tsx`; [extraContent] is its
 * `children` (a typed-word field or a small extra body).
 *
 * `ConfirmDialogGuardTest` fails on a hand-built cancel + confirm
 * `AlertDialog` anywhere else. A dialog that is a form, a picker or a wizard
 * keeps its own `AlertDialog`, each named with its reason in that test.
 */
@Composable
fun ConfirmDialog(
    title: String,
    /** Null when the title already says all of it. */
    body: String?,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
    pending: Boolean = false,
    error: String? = null,
    /**
     * Null hides the dismiss button AND the back/outside gesture, for the one
     * dialog that must not be closeable by accident: #314 shows recovery
     * codes exactly once, and a person who backs out of that screen has armed
     * a lock and thrown away the spare key. Everywhere else, leave it.
     */
    dismissLabel: String? = t("common.cancel"),
    confirmEnabled: Boolean = true,
    extraContent: (@Composable ColumnScope.() -> Unit)? = null,
    /** A body with a compact time in it: what a screen reader says in place of [body]. */
    bodySpoken: String? = null,
) {
    if (LocalAskingForCode.current) return
    AlertDialog(
        onDismissRequest = { if (!pending && dismissLabel != null) onDismiss() },
        // A press beside it would lose what was filled in.
        properties = DialogProperties(dismissOnClickOutside = extraContent == null),
        title = { Text(title) },
        text = {
            // #199 host type 4: the PLATFORM window keeps a floating dialog
            // above the keyboard (default DialogProperties). The debug guard
            // watches extraContent text fields (release-confirm, start-order)
            // in case that ever stops being true.
            Column(Modifier.assertAboveIme("dialog").verticalScroll(rememberScrollState())) {
                if (body != null) {
                    Text(
                        body,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = if (bodySpoken == null) Modifier else Modifier.semantics { contentDescription = bodySpoken },
                    )
                }
                extraContent?.invoke(this)
                InlineError(error, Modifier.announcesChanges())
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                enabled = confirmEnabled && !pending,
                colors = if (destructive) {
                    ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError,
                    )
                } else {
                    ButtonDefaults.buttonColors()
                },
            ) { Text(if (pending) t("settingsMore.working") else confirmLabel) }
        },
        dismissButton = dismissLabel?.let { label ->
            { SecondaryButton(onClick = onDismiss, enabled = !pending) { Text(label) } }
        },
    )
}

/** An underlined link that belongs to the sentence above it. Any other action is a [SecondaryButton]. */
@Composable
fun LinkButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit,
) {
    TextButton(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        // The usual pill would cut the corners off words that run over two lines.
        shape = RectangleShape,
        contentPadding = PaddingValues(vertical = 8.dp),
        colors = ButtonDefaults.textButtonColors(
            contentColor = MaterialTheme.colorScheme.secondary,
        ),
    ) {
        ProvideTextStyle(TextStyle(textDecoration = TextDecoration.Underline)) { content() }
    }
}

/** Calm one-sentence inline error under a form control. */
@Composable
fun InlineError(message: String?, modifier: Modifier = Modifier) {
    if (message != null) {
        androidx.compose.material3.Text(
            message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = modifier.padding(top = 6.dp),
        )
    }
}
