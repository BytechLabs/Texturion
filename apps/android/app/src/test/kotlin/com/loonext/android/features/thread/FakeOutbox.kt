package com.loonext.android.features.thread

/** A fake with the one property that matters: it outlives the controller. */
internal class FakeOutbox(initial: List<QueuedSend> = emptyList()) : Outbox {
    var rows: List<QueuedSend> = initial

    /** localId -> fileName -> bytes, standing in for the files on disk. */
    var files: Map<String, Map<String, ByteArray>> = emptyMap()

    override suspend fun all(): List<QueuedSend> = rows
    override suspend fun put(send: QueuedSend) {
        rows = rows.filterNot { it.localId == send.localId } + send
    }
    override suspend fun remove(localId: String) {
        rows = rows.filterNot { it.localId == localId }
        files = files - localId
    }

    override suspend fun saveMedia(
        localId: String,
        items: List<OutboxMediaBytes>,
    ): List<QueuedMedia> {
        val named = items.mapIndexed { index, item -> "$index.bin" to item }
        files = files + (localId to named.associate { (name, item) -> name to item.bytes })
        return named.map { (name, item) -> QueuedMedia(name, item.contentType, item.name) }
    }

    override suspend fun readMedia(localId: String, item: QueuedMedia): ByteArray? =
        files[localId]?.get(item.fileName)

    override suspend fun pruneMedia() {
        val live = rows.map { it.localId }.toSet()
        files = files.filterKeys { it in live }
    }

    override suspend fun clear() {
        rows = emptyList()
        files = emptyMap()
    }
}
