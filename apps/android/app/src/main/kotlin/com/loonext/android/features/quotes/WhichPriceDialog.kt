package com.loonext.android.features.quotes

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.loonext.android.core.i18n.LocalAppLocale
import com.loonext.android.core.i18n.t
import com.loonext.android.ui.common.Choice
import com.loonext.android.ui.common.ChoiceCards
import com.loonext.android.ui.common.ConfirmDialog
import com.loonext.android.ui.common.formatPhone

/** "They said yes" to a quote with several prices: which one (D282). */
@Composable
internal fun WhichPriceDialog(
    quote: Quote,
    onPick: (Int) -> Unit,
    onDismiss: () -> Unit,
    pending: Boolean = false,
    error: String? = null,
) {
    val who = quote.contact?.let { it.name?.ifBlank { null } ?: formatPhone(it.phone_e164) }
    var option by remember { mutableStateOf<Int?>(null) }
    ConfirmDialog(
        title = t("quotes.whichPrice"),
        body = listOfNotNull(who, quote.description).joinToString(", "),
        confirmLabel = t("quotes.markAccepted"),
        onConfirm = { option?.let(onPick) },
        onDismiss = { if (!pending) onDismiss() },
        pending = pending,
        error = error,
        confirmEnabled = option != null,
        extraContent = {
            Spacer(Modifier.height(8.dp))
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
