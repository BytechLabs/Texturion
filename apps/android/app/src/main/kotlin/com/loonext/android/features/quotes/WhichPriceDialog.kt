package com.loonext.android.features.quotes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.ConfirmDialog

/** "They said yes" to a quote with several prices: which one (D282). */
@Composable
internal fun WhichPriceDialog(
    quote: Quote,
    onPick: (Int) -> Unit,
    onDismiss: () -> Unit,
    pending: Boolean = false,
    error: String? = null,
) {
    var option by remember { mutableStateOf<Int?>(null) }
    ConfirmDialog(
        title = t("quotes.whichPrice"),
        body = null,
        confirmLabel = t("quotes.markAccepted"),
        onConfirm = { option?.let(onPick) },
        onDismiss = { if (!pending) onDismiss() },
        pending = pending,
        error = error,
        confirmEnabled = option != null,
        extraContent = {
            ChoiceCards(
                choices = quote.pricesOnOffer(LocalAppLocale.current).orEmpty().mapIndexed { index, price ->
                    Choice(index, price.name, trailing = price.amount)
                },
                selected = option,
                onSelect = { option = it },
                enabled = !pending,
            )
        },
    )
}
