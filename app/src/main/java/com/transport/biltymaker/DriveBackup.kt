package com.transport.biltymaker

import android.Manifest
import android.accounts.Account
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.google.android.gms.tasks.Tasks
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

internal class DriveBackup(private val context: Context) {
    private val prefs = context.getSharedPreferences("drive_backup", Context.MODE_PRIVATE)
    val email get() = prefs.getString("email", "").orEmpty()
    val automatic get() = prefs.getBoolean("automatic", false)
    val awaitingRestore get() = prefs.getBoolean("awaitingRestore", false)
    private val scheduler = context.getSystemService(JobScheduler::class.java)

    fun status() = JSONObject().put("email", email).put("automatic", automatic)
        .put("awaitingRestore", awaitingRestore)
        .put("lastSaved", prefs.getLong("lastSaved", 0)).put("issue", prefs.getString("issue", ""))

    fun request(preferredEmail: String = email) = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(SCOPE))).apply {
        if (preferredEmail.isNotBlank()) setAccount(Account(preferredEmail, "com.google"))
    }.build()

    fun connect(token: String, preferredEmail: String = "") {
        val account = accountEmail(token)
        require(preferredEmail.isBlank() || account.equals(preferredEmail, ignoreCase = true)) { "Choose the same Google account you entered." }
        require(email.isBlank() || email == account) { "Select the connected Google account." }
        prefs.edit().putString("email", account).remove("issue").apply()
    }

    fun connectAndStart(token: String, preferredEmail: String = ""): String? {
        val existingBackup = email.isBlank() && latest(token) != null
        connect(token, preferredEmail)
        if (existingBackup) prefs.edit().putBoolean("awaitingRestore", true).apply()
        if (awaitingRestore) return restore(token)
        setAutomatic(true)
        return null
    }

    fun completeRestore() {
        if (!awaitingRestore || email.isBlank()) return
        prefs.edit().remove("awaitingRestore").apply()
        setAutomatic(true)
    }

    private fun accountEmail(token: String): String {
        val user = JSONObject(http("$API/about?fields=user(emailAddress)", token).toString(Charsets.UTF_8))
            .getJSONObject("user").optString("emailAddress")
        check(user.isNotBlank()) { "Google Drive did not provide the account email." }
        return user
    }

    fun setAutomatic(enabled: Boolean) {
        if (enabled) {
            check(email.isNotBlank()) { "Connect Google Drive first." }
            check(!awaitingRestore) { "Restore your existing Drive backup first." }
            val info = backupJob(JOB).setPeriodic(TimeUnit.DAYS.toMillis(1)).build()
            check(scheduler.schedule(info) == JobScheduler.RESULT_SUCCESS) { "Android could not schedule the backup." }
        } else {
            scheduler.cancel(JOB)
            scheduler.cancel(CHANGE_JOB)
        }
        prefs.edit().putBoolean("automatic", enabled).apply()
        if (enabled) queueBackup()
    }

    private fun backupJob(id: Int) = JobInfo.Builder(id, ComponentName(context, DriveBackupJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)

    fun queueBackup() {
        if (!automatic || awaitingRestore || scheduler.getPendingJob(CHANGE_JOB) != null) return
        val job = backupJob(CHANGE_JOB).setMinimumLatency(TimeUnit.MINUTES.toMillis(1)).build()
        if (scheduler.schedule(job) != JobScheduler.RESULT_SUCCESS) {
            recordIssue("Android could not queue a backup. Try Back up now.")
        }
    }

    fun disconnect() {
        setAutomatic(false)
        prefs.edit().clear().apply()
    }

    fun recordIssue(text: String) {
        prefs.edit().putString("issue", text).apply()
    }

    private fun latest(token: String): JSONObject? {
        val query = Uri.encode("name = 'Bilty snapshot.json.gz'")
        val fields = Uri.encode("files(id,appProperties)")
        val url = "$API/files?spaces=appDataFolder&q=$query&orderBy=createdTime%20desc&pageSize=1&fields=$fields"
        return JSONObject(http(url, token).toString(Charsets.UTF_8)).getJSONArray("files").optJSONObject(0)
    }

    fun save(token: String, expectedEmail: String, manual: Boolean): Boolean = synchronized(uploadLock) {
        check(!awaitingRestore) { "Restore your existing Drive backup first." }
        check(email == expectedEmail && accountEmail(token) == expectedEmail) { "Reconnect the correct Google account." }
        val raw = BiltyStore(context).use { it.read() }
        if (raw.isBlank()) return false
        val data = JSONObject(raw)
        val records = data.getJSONArray("records")
        if (!manual && records.length() == 0 && data.getJSONObject("settings").optString("name").isBlank()) return false
        val remote = latest(token)
        if (!manual && records.length() == 0 && remote != null) return false
        check(records.length() > 0 || remote == null) { "Restore your existing Drive backup before uploading an empty bilty list." }
        val snapshot = JSONObject().put("format", "transport-bilty-maker.v1")
            .put("settings", data.getJSONObject("settings")).put("records", records)
            .put("counter", data.getLong("counter")).toString().toByteArray(Charsets.UTF_8)
        check(snapshot.size <= LIMIT) { "This backup exceeds the 32 MB restore limit." }
        val hash = MessageDigest.getInstance("SHA-256").digest(snapshot).joinToString("") { "%02x".format(it) }
        if (remote?.optJSONObject("appProperties")?.optString("sha256") == hash) {
            prefs.edit().remove("issue").apply()
            return false
        }
        check(email == expectedEmail) { "Google Drive was disconnected." }
        val metadata = JSONObject().put("name", "Bilty snapshot.json.gz")
            .put("parents", JSONArray().put("appDataFolder"))
            .put("mimeType", "application/gzip").put("appProperties", JSONObject().put("sha256", hash))
        val boundary = UUID.randomUUID().toString()
        val body = ByteArrayOutputStream()
        body.write(("--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$metadata\r\n" +
            "--$boundary\r\nContent-Type: application/gzip\r\n\r\n").toByteArray())
        GZIPOutputStream(body).use { it.write(snapshot) }
        body.write("\r\n--$boundary--\r\n".toByteArray())
        val response = http("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
            token, body.toByteArray(), "multipart/related; boundary=$boundary")
        check(JSONObject(response.toString(Charsets.UTF_8)).optString("id").isNotBlank()) { "Drive did not confirm the upload." }
        if (email == expectedEmail) {
            prefs.edit().putLong("lastSaved", System.currentTimeMillis()).remove("issue").apply()
            notifySaved()
        }
        true
    }

    fun restore(token: String): String {
        check(email == accountEmail(token)) { "Reconnect the correct Google account." }
        val id = latest(token)?.optString("id") ?: error("No Bilty backup was found in this Google account.")
        val bytes = http("$API/files/" + Uri.encode(id) + "?alt=media", token)
        return GZIPInputStream(bytes.inputStream()).use { readLimited(it).toString(Charsets.UTF_8) }
    }

    private fun notifySaved() {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("drive_backup", "Google Drive backups", NotificationManager.IMPORTANCE_DEFAULT))
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        if (!manager.areNotificationsEnabled()) return
        manager.notify(JOB, Notification.Builder(context, "drive_backup")
            .setSmallIcon(R.drawable.ic_bilty).setContentTitle("Bilty backup saved")
            .setContentText("Your records are saved in Google Drive · $email")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
    }

    private fun http(url: String, token: String, body: ByteArray? = null, contentType: String = ""): ByteArray {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 20000
            connection.readTimeout = 30000
            connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", contentType)
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }
            val code = connection.responseCode
            if (code == 401) throw SecurityException("Google Drive access expired. Reconnect your account.")
            check(code in 200..299) { "Drive request failed (HTTP $code). Check Drive access and storage." }
            return connection.inputStream.use(::readLimited)
        } finally {
            connection.disconnect()
        }
    }

    private fun readLimited(input: InputStream): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            check(output.size() + count <= LIMIT) { "The Drive backup exceeds 32 MB." }
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private companion object {
        const val SCOPE = "https://www.googleapis.com/auth/drive.appdata"
        const val API = "https://www.googleapis.com/drive/v3"
        const val LIMIT = 32_000_000
        const val JOB = 1738
        const val CHANGE_JOB = 1739
        val uploadLock = Any()
    }
}

class DriveBackupJob : JobService() {
    private val work = ConcurrentHashMap<Int, Thread>()

    override fun onStartJob(params: JobParameters): Boolean {
        val drive = DriveBackup(applicationContext)
        val account = drive.email
        if (!drive.automatic || account.isBlank()) return false
        val thread = Thread {
            var retry = false
            try {
                val result = Tasks.await(Identity.getAuthorizationClient(applicationContext).authorize(drive.request()), 30, TimeUnit.SECONDS)
                if (result.hasResolution()) drive.recordIssue("Reconnect Google Drive to resume automatic backup.")
                else if (drive.automatic && drive.email == account) {
                    drive.save(checkNotNull(result.accessToken), account, manual = false)
                }
            } catch (error: Exception) {
                if (drive.automatic && drive.email == account && work[params.jobId] === Thread.currentThread()) {
                    drive.recordIssue("Automatic backup could not finish. Check Google Drive under Backup & Restore.")
                    retry = error is java.io.IOException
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
        return DriveBackup(applicationContext).automatic
    }
}
