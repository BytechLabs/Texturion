package com.loonext.android.features.contacts

import com.loonext.android.core.auth.await
import com.loonext.android.core.model.Attachment
import com.loonext.android.core.net.ApiClient
import com.loonext.android.core.net.ApiErrorCode
import com.loonext.android.core.net.ApiException
import com.loonext.android.core.net.apiUrl
import com.loonext.android.features.attachments.AttachmentPreview
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/**
 * Multipart/form-data POST for the /v1 upload endpoints (contact CSV/vCard
 * import, note file attachments). ApiClient only speaks JSON bodies, so this
 * helper reuses its OkHttp client + session refresh + SPEC §7 envelope
 * decoding for file uploads. Lives here because both upload doors (contacts
 * import, task-note files) belong to this feature pair.
 */
class MultipartClient(private val api: ApiClient, private val baseUrl: String) {

    /**
     * POST [path] with string [fields] plus one file part. Returns the raw
     * response body on 2xx; throws [ApiException] with the decoded envelope
     * code otherwise (unauthorized when the session can't be refreshed).
     *
     * [fields] is an ordered LIST of parts, not a map, because a multipart form
     * is one and a map is not: #248's `column` is sent once per column of the
     * uploaded file, and the map this took until then could not say a name twice.
     * A shape that cannot express the answer the server asks for is a shape that
     * quietly loses it.
     */
    suspend fun postFile(
        path: String,
        companyId: String,
        fields: List<Pair<String, String>>,
        fileField: String,
        fileName: String,
        contentType: String,
        bytes: ByteArray,
        /**
         * #240: the bounded preview, when this phone made one. A second file
         * part rather than a second request — it belongs to the same row, and
         * the server validates it against the original's size, so they have to
         * arrive together.
         */
        preview: ByteArray? = null,
        /** Stops when somebody else has signed in since the file was queued. */
        expectedUserId: String? = null,
    ): String {
        val session = api.freshSession() ?: throw ApiException(
            ApiErrorCode.UNAUTHORIZED,
            "You're signed out.",
            401,
            messageKey = "common.errSignedOut",
        )
        if (expectedUserId != null && session.userId != expectedUserId) throw CancellationException()
        val body = MultipartBody.Builder().setType(MultipartBody.FORM).apply {
            fields.forEach { (name, value) -> addFormDataPart(name, value) }
            addFormDataPart(
                fileField,
                fileName,
                bytes.toRequestBody(contentType.toMediaTypeOrNull()),
            )
            preview?.let {
                addFormDataPart(
                    "preview",
                    AttachmentPreview.FILE_NAME,
                    it.toRequestBody("image/jpeg".toMediaTypeOrNull()),
                )
            }
        }.build()
        val request = Request.Builder()
            .url(apiUrl(baseUrl, path))
            .header("Authorization", "Bearer ${session.accessToken}")
            .header("X-Company-Id", companyId)
            .post(body)
            .build()
        val response = try {
            api.http.newCall(request).await()
        } catch (cause: IOException) {
            throw ApiException(
                ApiErrorCode.NETWORK,
                "Can't reach Loonext. Check your connection.",
                0,
                messageKey = "common.errNetwork",
            )
        }
        val (status, text) = response.use { it.code to it.body?.string().orEmpty() }
        return ApiClient.RawResponse(status, text).expectSuccess(api.json)
    }

    /**
     * Upload one staged file onto a posted note (D19): task/note files enter ONLY
     * through `owner_type='note'` — a direct task upload is a 422 by design.
     */
    suspend fun uploadNoteFile(
        companyId: String,
        noteId: String,
        fileName: String,
        contentType: String,
        bytes: ByteArray,
        // #689: a file on a task comment goes to owner_type 'task_comment'.
        ownerType: String = "note",
        expectedUserId: String? = null,
    ): Attachment {
        val preview = withContext(Dispatchers.IO) {
            AttachmentPreview.make(contentType, bytes)
        }
        val saved = postFile(
            path = "/v1/attachments",
            companyId = companyId,
            fields = listOf("owner_type" to ownerType, "owner_id" to noteId),
            fileField = "file",
            fileName = fileName,
            contentType = contentType,
            bytes = bytes,
            preview = preview,
            expectedUserId = expectedUserId,
        )
        return api.decodeBody("/v1/attachments", saved)
    }
}
