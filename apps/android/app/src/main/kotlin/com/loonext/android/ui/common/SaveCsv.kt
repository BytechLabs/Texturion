package com.loonext.android.ui.common

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** [start] takes the name the file is offered under. */
class CsvSave internal constructor(val isSaving: Boolean, val start: (String) -> Unit)

/**
 * Saves a CSV where the reader chooses. A long list is too big to hand to the share
 * sheet, so it is written to a file instead. [onDone] gets the error, or null.
 */
@Composable
fun rememberCsvSave(load: suspend () -> String, onDone: suspend (Exception?) -> Unit): CsvSave {
    val context = LocalContext.current
    val coroutines = rememberCoroutineScope()
    var isSaving by remember { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("text/csv"),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        isSaving = true
        coroutines.launch {
            val error = try {
                val csv = load()
                withContext(Dispatchers.IO) {
                    context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(csvExportBytes(csv)) }
                        ?: throw IllegalStateException("no stream")
                }
                null
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (cause: Exception) {
                cause
            } finally {
                isSaving = false
            }
            onDone(error)
        }
    }
    return CsvSave(isSaving, launcher::launch)
}
