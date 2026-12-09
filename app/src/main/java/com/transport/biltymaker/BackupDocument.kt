package com.transport.biltymaker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

internal class BackupDocument(private val context: Context) {
    private val resolver = context.contentResolver
    private val prefs = context.getSharedPreferences("backup_document", Context.MODE_PRIVATE)
    private val scheduler = context.getSystemService(JobScheduler::class.java)
    private val uri get() = prefs.getString("uri", null)?.let(Uri::parse)
    val linked get() = uri != null

    fun status() = JSONObject().put("linked", linked)
        .put("name", prefs.getString("name", "Bilty_Backup.json"))
        .put("lastSaved", prefs.getLong("lastSaved", 0))
        .put("issue", prefs.getString("issue", ""))

    fun create(destination: Uri, flags: Int): String = synchronized(lock) {
        val snapshot = checkNotNull(snapshot(allowEmptyStore = true))
        write(destination, snapshot)
        if (link(destination, flags, snapshot, saved = true)) {
            notifySaved()
            "Backup file written. Automatic updates are on."
        } else {
            "Backup file written. This location only allows one-time saves."
        }
    }

    fun open(source: Uri): ByteArray = read(source).also {
        check(it.isNotEmpty()) { "This backup file is empty. Choose an existing bilty backup." }
    }

    fun readLinked(): Pair<Uri, ByteArray> {
        val source = checkNotNull(uri) { "Choose a backup file first." }
        return source to open(source)
    }

    fun resumeAfterRestore(source: Uri, flags: Int, original: ByteArray): String = synchronized(lock) {
        if (source == uri) {
            prefs.edit().putString("hash", hash(original)).remove("pending").remove("issue").apply()
            queue()
            "Backup restored. Automatic updates are on."
        } else if (link(source, flags, original, saved = false)) {
            queue()
            "Backup restored. Automatic updates are on."
        } else {
            "Backup restored. To enable automatic updates, create a new backup file."
        }
    }

    private fun link(destination: Uri, flags: Int, bytes: ByteArray, saved: Boolean): Boolean {
        if (flags and ACCESS != ACCESS || !supportsWrite(destination)) return false
        val persistence = runCatching { resolver.takePersistableUriPermission(destination, ACCESS) }
        if (persistence.isFailure) return false
        val previous = uri
        val day = job(DAILY).setPeriodic(TimeUnit.DAYS.toMillis(1)).build()
        if (scheduler.schedule(day) != JobScheduler.RESULT_SUCCESS) {
            if (previous != destination) release(destination)
            return false
        }
        prefs.edit().clear().putString("uri", destination.toString()).putString("hash", hash(bytes))
            .putString("name", displayName(destination))
            .putLong("lastSaved", if (saved) System.currentTimeMillis() else 0).apply()
        if (previous != null && previous != destination) release(previous)
        return true
    }

    fun disconnect() = synchronized(lock) {
        scheduler.cancel(DAILY)
        scheduler.cancel(CHANGE)
        uri?.let(::release)
        prefs.edit().clear().apply()
    }

    private fun release(destination: Uri) {
        runCatching { resolver.releasePersistableUriPermission(destination, ACCESS) }
    }

    private fun supportsWrite(destination: Uri): Boolean = runCatching {
        resolver.query(destination, arrayOf(DocumentsContract.Document.COLUMN_FLAGS), null, null, null)
            ?.use { it.moveToFirst() && it.getInt(0) and DocumentsContract.Document.FLAG_SUPPORTS_WRITE != 0 } == true
    }.getOrDefault(false)

    private fun displayName(destination: Uri): String = runCatching {
        resolver.query(destination, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
    }.getOrNull() ?: "Bilty_Backup.json"

    private fun job(id: Int) = JobInfo.Builder(id, ComponentName(context, BackupDocumentJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)

    fun queue() {
        if (!linked || scheduler.getPendingJob(CHANGE) != null) return
        val change = job(CHANGE).setMinimumLatency(TimeUnit.MINUTES.toMillis(1)).build()
        if (scheduler.schedule(change) != JobScheduler.RESULT_SUCCESS) {
            recordIssue("Could not schedule an update. Use Back up now.")
        }
    }

    fun save(): Boolean = synchronized(lock) {
        val destination = checkNotNull(uri) { "Choose a backup file first." }
        val snapshot = snapshot() ?: return false
        val existing = read(destination)
        val current = hash(existing)
        // Some providers support write mode without truncating. Whitespace is valid after the JSON object.
        val updated = if (snapshot.size >= existing.size) snapshot
            else snapshot.copyOf(existing.size).apply { fill(32, snapshot.size) }
        val desired = hash(updated)
        val known = prefs.getString("hash", null)
        val pending = prefs.getString("pending", null)
        check(current == known || current == pending) {
            "The backup file changed. Restore from it before saving, or create a new backup."
        }
        if (current == desired) {
            if (pending == desired) markSaved(desired) else prefs.edit().remove("issue").apply()
            return false
        }
        // Remember the attempted content so a retry can recognize an update accepted by the provider.
        check(prefs.edit().putString("hash", current).putString("pending", desired).commit())
        write(destination, updated)
        if (hash(read(destination)) != desired) throw IOException("The file update is waiting for the storage provider. Check Drive and try again.")
        markSaved(desired)
        true
    }

    private fun markSaved(hash: String) {
        prefs.edit().putString("hash", hash).remove("pending").remove("issue")
            .putLong("lastSaved", System.currentTimeMillis()).apply()
        notifySaved()
    }

    fun recordIssue(issue: String) {
        if (linked) prefs.edit().putString("issue", issue).apply()
    }

    private fun snapshot(allowEmptyStore: Boolean = false): ByteArray? {
        val raw = BiltyStore(context).use { it.read() }
        if (raw.isBlank() && !allowEmptyStore) return null
        val state = if (raw.isBlank()) JSONObject() else JSONObject(raw)
        val bytes = JSONObject().put("format", "transport-bilty-maker.v1")
            .put("settings", state.optJSONObject("settings") ?: JSONObject().put("name", ""))
            .put("records", state.optJSONArray("records") ?: JSONArray())
            .put("counter", state.optLong("counter")).toString().toByteArray(Charsets.UTF_8)
        check(bytes.size <= LIMIT) { "This backup exceeds the 32 MB restore limit." }
        return bytes
    }

    private fun read(destination: Uri): ByteArray {
        val stream = resolver.openInputStream(destination) ?: throw IOException("Could not read the backup file.")
        return stream.use { input ->
            val result = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            while (true) {
                val length = input.read(buffer)
                if (length < 0) break
                check(result.size() + length <= LIMIT) { "This backup exceeds the 32 MB restore limit." }
                result.write(buffer, 0, length)
            }
            result.toByteArray()
        }
    }

    private fun write(destination: Uri, bytes: ByteArray) {
        val stream = resolver.openOutputStream(destination, "w") ?: throw IOException("Could not open the backup file for writing.")
        stream.use { it.write(bytes) }
    }

    private fun hash(bytes: ByteArray) = android.util.Base64.encodeToString(
        MessageDigest.getInstance("SHA-256").digest(bytes), android.util.Base64.NO_WRAP
    )

    private fun notifySaved() {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        runCatching {
            manager.createNotificationChannel(NotificationChannel("backup_file", "Bilty backup file", NotificationManager.IMPORTANCE_DEFAULT))
            manager.notify(DAILY, Notification.Builder(context, "backup_file")
                .setSmallIcon(R.drawable.ic_bilty).setContentTitle("Bilty backup file updated")
                .setContentText("Check your Drive sync for upload status.")
                .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
        }
    }

    private companion object {
        const val ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        const val LIMIT = 32_000_000
        const val DAILY = 1740
        const val CHANGE = 1741
        val lock = Any()
    }
}

class BackupDocumentJob : JobService() {
    private val work = ConcurrentHashMap<Int, Thread>()

    override fun onStartJob(params: JobParameters): Boolean {
        val backup = BackupDocument(applicationContext)
        if (!backup.linked) return false
        val thread = Thread {
            var retry = false
            try {
                backup.save()
            } catch (error: Exception) {
                if (work[params.jobId] === Thread.currentThread()) {
                    backup.recordIssue(error.message ?: "Could not update the backup file.")
                    retry = error is IOException
                }
            } finally {
                if (work.remove(params.jobId, Thread.currentThread())) jobFinished(params, retry)
            }
        }
        work[params.jobId] = thread
        thread.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        work.remove(params.jobId)?.interrupt()
        return BackupDocument(applicationContext).linked
    }
}
