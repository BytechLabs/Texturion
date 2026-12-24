package com.loonext.android.features.tasks

import android.content.Context
import android.net.Uri
import androidx.annotation.MainThread
import com.loonext.android.features.compose.ComposerDrafts
import com.loonext.android.features.compose.ComposerState
import com.loonext.android.features.contacts.MultipartClient
import com.loonext.android.features.contacts.uploadNoteFile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal data class TaskNoteFile(val uri: Uri, val name: String, val size: Long, val mime: String)

internal sealed interface TaskNoteProgress {
    data object Idle : TaskNoteProgress
    data object Posting : TaskNoteProgress
    data class Uploading(val current: Int, val total: Int) : TaskNoteProgress
    data class Posted(val note: PostedNote) : TaskNoteProgress
    data class Failed(val cause: Exception) : TaskNoteProgress
}

/** [missing] didn't upload. Sending again adds them to the same note. */
internal data class PostedNote(val id: String, val missing: List<TaskNoteFile>)

internal data class TaskNoteDraft(
    val companyId: String,
    val taskId: String,
    /** The thread the note goes in. Null keeps it on the task alone. */
    val conversationId: String?,
    val body: String,
    val files: List<TaskNoteFile>,
    /** The note the files belong to, when it was posted without them. */
    val addTo: String?,
)

internal class TaskNoteSubmission(
    private val scope: CoroutineScope,
    val draft: ComposerState,
    private val post: suspend (TaskNoteDraft, (TaskNoteProgress.Uploading) -> Unit) -> PostedNote,
) {
    private var job: Job? = null
    private val _progress = MutableStateFlow<TaskNoteProgress>(TaskNoteProgress.Idle)
    val progress = _progress.asStateFlow()

    @MainThread
    fun send(
        companyId: String,
        taskId: String,
        conversationId: String?,
        files: List<TaskNoteFile>,
        noteMissingFiles: String? = null,
    ): Boolean {
        if (_progress.value != TaskNoteProgress.Idle) return false
        val body = draft.text.trim()
        // New words are a new note.
        val addTo = noteMissingFiles.takeIf { body.isEmpty() }
        if (body.isEmpty() && (files.isEmpty() || (conversationId == null && addTo == null))) return false
        val note = TaskNoteDraft(companyId, taskId, conversationId, body, files, addTo)
        _progress.value = TaskNoteProgress.Posting
        job = scope.launch(Dispatchers.Main) {
            try {
                val posted = post(note) { _progress.value = it }
                draft.clearForSend()
                _progress.value = TaskNoteProgress.Posted(posted)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                _progress.value = TaskNoteProgress.Failed(cause)
            } finally {
                job = null
            }
        }
        return true
    }

    @MainThread
    fun consumeResult(result: TaskNoteProgress): Boolean =
        _progress.compareAndSet(result, TaskNoteProgress.Idle)

    @MainThread
    fun clear() {
        job?.cancel()
        draft.clearForSend()
        _progress.value = TaskNoteProgress.Idle
    }
}

internal class TaskNoteUploads(
    private val scope: CoroutineScope,
    private val context: Context,
    private val drafts: ComposerDrafts,
    private val mutations: TaskMutations,
    private val multipart: MultipartClient,
) {
    private val composers = mutableMapOf<String, TaskNoteSubmission>()

    @MainThread
    fun forTask(taskId: String): TaskNoteSubmission = composers.getOrPut(taskId) {
        TaskNoteSubmission(scope, ComposerState("task:$taskId", drafts, scope), ::post)
    }

    @MainThread
    fun clear() {
        composers.values.forEach(TaskNoteSubmission::clear)
        composers.clear()
    }

    private suspend fun post(note: TaskNoteDraft, update: (TaskNoteProgress.Uploading) -> Unit): PostedNote {
        val noteId = note.addTo ?: if (note.conversationId == null) {
            mutations.addComment(note.companyId, note.taskId, note.body).id
        } else {
            mutations.postNote(note.companyId, note.conversationId, note.body, note.taskId).id
        }
        val ownerType = if (note.conversationId == null) "task_comment" else "note"
        val missing = mutableListOf<TaskNoteFile>()
        note.files.forEachIndexed { index, file ->
            update(TaskNoteProgress.Uploading(index + 1, note.files.size))
            try {
                val bytes = withContext(Dispatchers.IO) {
                    context.contentResolver.openInputStream(file.uri)?.use { it.readBytes() }
                }
                if (bytes == null) {
                    missing += file
                } else {
                    multipart.uploadNoteFile(
                        companyId = note.companyId,
                        noteId = noteId,
                        fileName = file.name,
                        contentType = file.mime,
                        bytes = bytes,
                        ownerType = ownerType,
                    )
                }
            } catch (cause: CancellationException) {
                throw cause
            } catch (_: Exception) {
                missing += file
            }
        }
        return PostedNote(noteId, missing)
    }
}
