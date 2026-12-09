package com.transport.biltymaker

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.DocumentsContract
import android.util.AtomicFile
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import com.google.android.gms.auth.api.identity.Identity
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var view: WebView
    private lateinit var store: BiltyStore
    private lateinit var drive: DriveBackup
    private lateinit var backupDocument: BackupDocument
    private data class OpenBackup(val uri: Uri, val flags: Int, val bytes: ByteArray) {
        val text by lazy { bytes.toString(Charsets.UTF_8) }
    }
    @Volatile private var openBackup: OpenBackup? = null
    private val backupDocumentResult = AtomicReference("")
    private var backupDocumentBusy = false
    private var backupDocumentPicker = false
    private var driveAction: String? = null
    private var driveEmail: String = ""
    @Volatile private var driveRestore: String? = null
    private var picker: ValueCallback<Array<Uri>>? = null
    private var pendingPath: String? = null
    private val reportLock = Any()
    private var reportFile: File? = null
    private var reportSize = 0L
    private val io = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = BiltyStore(applicationContext)
        drive = DriveBackup(applicationContext)
        backupDocument = BackupDocument(applicationContext)
        backupDocumentPicker = savedInstanceState?.getBoolean("backupDocumentPicker") == true
        backupDocumentBusy = backupDocumentPicker
        driveAction = savedInstanceState?.getString("driveAction")
        driveEmail = savedInstanceState?.getString("driveEmail").orEmpty()
        pendingPath = savedInstanceState?.getString("pendingPath")
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val background = getColor(R.color.workspace_background)
        view = WebView(this).apply {
            setBackgroundColor(background)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.blockNetworkLoads = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportMultipleWindows(false)
            addJavascriptInterface(Bridge(), "BiltyAndroid")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    request.url.toString() != APP_URL

                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                    if (request.url.toString() == APP_URL && request.isForMainFrame && request.method == "GET") {
                        return WebResourceResponse("text/html", "UTF-8", assets.open("index.html"))
                    }
                    return WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), null)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams
                ): Boolean {
                    picker?.onReceiveValue(null)
                    picker = callback
                    val types = params.acceptTypes
                    val type = when {
                        types.any { it.startsWith("image/") } -> "image/*"
                        else -> "application/json"
                    }
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        this.type = type
                        if (type == "application/json") {
                            this.type = "*/*"
                            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
                        }
                    }
                    try {
                        startActivityForResult(intent, PICK_FILE)
                    } catch (_: ActivityNotFoundException) {
                        picker = null
                        callback.onReceiveValue(null)
                        message("No file picker is available.")
                    }
                    return true
                }
            }
        }
        val container = android.widget.FrameLayout(this).apply {
            setBackgroundColor(background)
            addView(view)
        }
        setContentView(container)
        ViewCompat.setOnApplyWindowInsetsListener(container) { target, insets ->
            val area = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            target.setPadding(area.left, area.top, area.right, area.bottom)
            insets
        }
        ViewCompat.requestApplyInsets(container)
        view.loadUrl(APP_URL)
    }

    private inner class Bridge {
        @JavascriptInterface
        fun driveConnect(email: String) = runOnUiThread {
            if (driveAction != null) return@runOnUiThread
            val account = email.trim()
            if (account.length > 254 || !android.util.Patterns.EMAIL_ADDRESS.matcher(account).matches()) {
                sendDriveResult("Enter a valid Google account email.", error = true)
            } else authorizeDrive("connect", account)
        }

        @JavascriptInterface
        fun driveStatus(): String = drive.status().toString()

        @JavascriptInterface
        fun queueDriveBackup() {
            runCatching { drive.queueBackup() }.onFailure {
                drive.recordIssue("Android could not queue a Drive backup.")
            }
            runCatching { backupDocument.queue() }.onFailure {
                backupDocument.recordIssue("Could not schedule an update. Use Back up now.")
            }
        }

        @JavascriptInterface
        fun backupDocumentStatus(): String = backupDocument.status().toString()

        @JavascriptInterface
        fun takeBackupDocumentResult(): String = backupDocumentResult.getAndSet("")

        @JavascriptInterface
        fun backupDocumentChunk(offset: Int): String {
            val text = openBackup?.text ?: return ""
            if (offset !in text.indices) return ""
            return text.substring(offset, minOf(offset + 65536, text.length))
        }

        @JavascriptInterface
        fun backupDocumentCommand(action: String) = runOnUiThread {
            if (backupDocumentBusy) return@runOnUiThread
            when (action) {
                "create", "open" -> openBackupPicker(action == "create")
                "save", "restore", "restored", "disconnect" -> runBackupDocument {
                    when (action) {
                        "save" -> if (backupDocument.save()) "Backup file updated." else "Backup file is up to date."
                        "restore" -> {
                            val (source, bytes) = backupDocument.readLinked()
                            openBackup = OpenBackup(source, 0, bytes)
                            ""
                        }
                        "restored" -> {
                            val backup = checkNotNull(openBackup) { "Reopen the backup file." }
                            openBackup = null
                            backupDocument.resumeAfterRestore(backup.uri, backup.flags, backup.bytes)
                        }
                        else -> {
                            openBackup = null
                            backupDocument.disconnect()
                            "Backup file disconnected."
                        }
                    }
                }
            }
        }

        @JavascriptInterface
        fun driveCommand(action: String) = runOnUiThread {
            if (driveAction != null) return@runOnUiThread
            when (action) {
                "connect", "save", "restore" -> authorizeDrive(action)
                "enable", "disable", "disconnect", "restore-complete" -> {
                    val result = runCatching {
                        when (action) {
                            "disconnect" -> drive.disconnect()
                            "restore-complete" -> drive.completeRestore()
                            else -> drive.setAutomatic(action == "enable")
                        }
                        if (drive.automatic) allowBackupNotifications()
                    }
                    sendDriveResult(result.exceptionOrNull()?.message.orEmpty(), error = result.isFailure)
                }
            }
        }

        @JavascriptInterface
        fun driveRestoreChunk(offset: Int): String {
            val data = driveRestore ?: return ""
            if (offset == data.length) driveRestore = null
            if (offset < 0 || offset >= data.length) return ""
            return data.substring(offset, minOf(offset + 65536, data.length))
        }
        @JavascriptInterface
        fun readState(): String = try {
            store.read()
        } catch (_: Exception) {
            // An invalid payload prompts recovery in the UI without clearing the database.
            "unreadable"
        }

        @JavascriptInterface
        fun writeState(raw: String): String = try {
            store.write(raw)
            ""
        } catch (_: Exception) {
            "Could not save on this device. Check available storage."
        }

        @JavascriptInterface
        fun beginReport(name: String, bytes: Long): String = synchronized(reportLock) {
            try {
                require(reportFile == null && bytes > 0)
                require(name.matches(Regex("Bilties_[0-9-]{10}_to_[0-9-]{10}\\.pdf")))
                val folder = File(cacheDir, "reports/" + java.util.UUID.randomUUID())
                check(folder.mkdirs())
                reportFile = File(folder, name)
                reportSize = bytes
                ""
            } catch (_: Exception) { "Could not start the PDF export." }
        }

        @JavascriptInterface
        fun appendReport(data: String): String = synchronized(reportLock) {
            try {
                val file = checkNotNull(reportFile)
                require(data.length in 1..262144)
                val bytes = Base64.decode(data, Base64.DEFAULT)
                val length = file.length()
                require(length + bytes.size <= reportSize)
                if (length == 0L) require(bytes.size >= 5 && bytes.copyOf(5).toString(Charsets.US_ASCII) == "%PDF-")
                file.appendBytes(bytes)
                ""
            } catch (_: Exception) { "Could not write the PDF. Check available storage." }
        }

        @JavascriptInterface
        fun finishReport(action: String): String = synchronized(reportLock) {
            val file = reportFile
            if (file == null || file.length() != reportSize || action !in setOf("save", "share")) {
                return@synchronized "The PDF report could not be completed."
            }
            reportFile = null
            runOnUiThread {
                if (action == "save") saveFile(file, "application/pdf") else sharePdf(file, false)
            }
            ""
        }

        @JavascriptInterface
        fun cancelReport() = discardReport()

        @JavascriptInterface
        fun pdf(action: String, name: String, data: String): String = try {
            require(action in setOf("cache", "save", "share", "whatsapp"))
            require(name.matches(Regex("Bilty_[A-Za-z0-9_-]{1,24}\\.pdf")))
            require(data.length in 8..8_000_000)
            val bytes = Base64.decode(data, Base64.DEFAULT)
            require(bytes.copyOfRange(0, 5).toString(Charsets.US_ASCII) == "%PDF-")
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            val directory = File(filesDir, "pdfs/" + digest)
            check(directory.mkdirs() || directory.isDirectory)
            val pdf = File(directory, name)
            if (!pdf.isFile) atomicWrite(pdf, bytes)
            if (action != "cache") runOnUiThread {
                if (action == "save") saveFile(pdf, "application/pdf")
                else sharePdf(pdf, action == "whatsapp")
            }
            ""
        } catch (_: Exception) {
            "Could not prepare the PDF. Check available storage."
        }

        @JavascriptInterface
        fun exportBackup(name: String, raw: String): String = try {
            require(name.matches(Regex("Bilty_Backup_[0-9-]{10}\\.json")) && raw.length <= 32_000_000)
            val directory = File(cacheDir, "backups")
            check(directory.mkdirs() || directory.isDirectory)
            val file = File(directory, name)
            atomicWrite(file, raw.toByteArray(Charsets.UTF_8))
            runOnUiThread { saveFile(file, "application/json") }
            ""
        } catch (_: Exception) {
            "Could not prepare the backup. Check available storage."
        }
    }

    private fun discardReport() = synchronized(reportLock) {
        reportFile?.let { file -> file.delete(); file.parentFile?.delete() }
        reportFile = null
    }

    private fun authorizeDrive(action: String, preferredEmail: String = drive.email) {
        driveAction = action
        driveEmail = preferredEmail
        Identity.getAuthorizationClient(this).authorize(drive.request(preferredEmail))
            .addOnSuccessListener(this) { result ->
                if (result.hasResolution()) {
                    try {
                        startIntentSenderForResult(checkNotNull(result.pendingIntent).intentSender, DRIVE_AUTH, null, 0, 0, 0)
                    } catch (_: Exception) {
                        sendDriveResult("Could not open Google account consent.", error = true)
                    }
                } else finishDriveAction(result.accessToken)
            }
            .addOnFailureListener(this) { sendDriveResult("Google authorization failed. Check the account and app registration.", error = true) }
    }

    private fun finishDriveAction(token: String?) {
        val action = driveAction ?: return
        val preferredEmail = driveEmail
        if (token == null) {
            sendDriveResult("Google Drive access was not granted.", error = true)
            return
        }
        io.execute {
            driveRestore = null
            val outcome = runCatching {
                if (action != "connect") drive.connect(token)
                when (action) {
                    "save" -> if (drive.save(token, drive.email, manual = true)) "Bilty backup saved in Google Drive."
                        else if (drive.status().optLong("lastSaved") > 0) "Your Drive backup is up to date."
                        else "No new backup was uploaded."
                    "restore" -> { driveRestore = drive.restore(token); "" }
                    else -> {
                        driveRestore = drive.connectAndStart(token, preferredEmail)
                        if (driveRestore == null) "Google Drive connected. Automatic backup is on." else ""
                    }
                }
            }
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                sendDriveResult(outcome.getOrElse { it.message ?: "Google Drive request failed." },
                    error = outcome.isFailure, restore = outcome.isSuccess && driveRestore != null)
                if (outcome.isSuccess && action == "connect" && drive.automatic) allowBackupNotifications()
            }
        }
    }

    private fun allowBackupNotifications() {
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 44)
        }
    }

    private fun sendDriveResult(message: String, error: Boolean = false, restore: Boolean = false) {
        driveAction = null
        driveEmail = ""
        val result = JSONObject().put("message", message).put("error", error).put("restore", restore)
        view.evaluateJavascript("window.dispatchEvent(new CustomEvent('bilty-drive', {detail: JSON.parse(" +
            JSONObject.quote(result.toString()) + ")}))", null)
    }

    private fun openBackupPicker(create: Boolean) {
        openBackup = null
        val intent = Intent(if (create) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            if (create) {
                type = "application/json"
                putExtra(Intent.EXTRA_TITLE, "Bilty_Backup.json")
            } else {
                type = "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
            }
        }
        try {
            backupDocumentBusy = true
            backupDocumentPicker = true
            startActivityForResult(intent, if (create) CREATE_BACKUP else OPEN_BACKUP)
        } catch (_: ActivityNotFoundException) {
            sendBackupDocumentResult("No Android file picker is available.", error = true)
        }
    }

    private fun runBackupDocument(action: () -> String) {
        backupDocumentBusy = true
        io.execute {
            val wasLinked = backupDocument.linked
            val result = runCatching(action)
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                sendBackupDocumentResult(
                    result.getOrElse { error ->
                        if (error is SecurityException) "Android lost access to this backup file. Choose it again."
                        else error.message ?: "Could not access the backup file."
                    },
                    error = result.isFailure,
                    restore = result.isSuccess && result.getOrNull().isNullOrEmpty() && openBackup != null,
                )
                if (result.isSuccess && backupDocument.linked && !wasLinked) allowBackupNotifications()
            }
        }
    }

    private fun sendBackupDocumentResult(message: String, error: Boolean = false, restore: Boolean = false) {
        backupDocumentBusy = false
        backupDocumentPicker = false
        backupDocumentResult.set(JSONObject().put("message", message).put("error", error).put("restore", restore).toString())
        view.evaluateJavascript("window.dispatchEvent(new Event('bilty-backup-document'))", null)
    }

    private fun atomicWrite(file: File, bytes: ByteArray) {
        val atomicFile = AtomicFile(file)
        val output = atomicFile.startWrite()
        try {
            output.write(bytes)
            atomicFile.finishWrite(output)
        } catch (error: Exception) {
            atomicFile.failWrite(output)
            throw error
        }
    }

    private fun saveFile(file: File, mime: String) {
        if (pendingPath != null) return message("Finish the current file picker first.")
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            type = mime
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_TITLE, file.name)
            putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(
                "content://com.android.externalstorage.documents/document/primary%3ADocuments"
            ))
        }
        try {
            pendingPath = file.absolutePath
            startActivityForResult(intent, SAVE_FILE)
        } catch (_: ActivityNotFoundException) {
            pendingPath = null
            message("No file picker is available.")
        }
    }

    private fun sharePdf(file: File, whatsApp: Boolean) {
        val uri = FileProvider.getUriForFile(this, packageName + ".files", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = ClipData.newUri(contentResolver, file.name, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            if (whatsApp) {
                val target = listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull {
                    Intent(intent).setPackage(it).resolveActivity(packageManager) != null
                }
                if (target != null) {
                    try {
                        startActivity(Intent(intent).setPackage(target))
                        return
                    } catch (_: ActivityNotFoundException) {
                        // WhatsApp may have been removed after resolving the intent.
                    }
                }
            }
            startActivity(Intent.createChooser(intent, "Share bilty PDF"))
        } catch (_: Exception) {
            message("No app could share the PDF. You can still save it on this phone.")
        }
    }

    private fun message(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("pendingPath", pendingPath)
        outState.putString("driveAction", driveAction)
        outState.putString("driveEmail", driveEmail)
        outState.putBoolean("backupDocumentPicker", backupDocumentPicker)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Uses platform document intents")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == DRIVE_AUTH) {
            if (resultCode != RESULT_OK || data == null) sendDriveResult("Google Drive connection was canceled.", error = true)
            else runCatching { Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data).accessToken }
                .onSuccess(::finishDriveAction)
                .onFailure { sendDriveResult("Could not authorize Google Drive.", error = true) }
        } else if (requestCode == CREATE_BACKUP || requestCode == OPEN_BACKUP) {
            backupDocumentPicker = false
            val source = data?.data
            if (resultCode != RESULT_OK || source == null) {
                sendBackupDocumentResult("")
            } else {
                runBackupDocument {
                    if (requestCode == CREATE_BACKUP) backupDocument.create(source, data.flags)
                    else {
                        openBackup = OpenBackup(source, data.flags, backupDocument.open(source))
                        ""
                    }
                }
            }
        } else if (requestCode == PICK_FILE) {
            picker?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            picker = null
        } else if (requestCode == SAVE_FILE) {
            val path = pendingPath
            pendingPath = null
            val uri = data?.data
            if (resultCode != RESULT_OK || uri == null || path == null) return
            io.execute {
                val source = File(path)
                val success = runCatching {
                    val destination = checkNotNull(contentResolver.openOutputStream(uri, "wt"))
                    destination.use { output -> source.inputStream().use { it.copyTo(output) } }
                    if (source.parentFile == File(cacheDir, "backups")) source.delete()
                }.isSuccess
                runOnUiThread { message(if (success) "File saved." else "Could not save the file.") }
            }
        }
    }

    @Deprecated("WebView screen navigation")
    override fun onBackPressed() {
        view.evaluateJavascript("Boolean(window.biltyBack?.())") { consumed ->
            if (consumed != "true") finish()
        }
    }

    override fun onDestroy() {
        discardReport()
        picker?.onReceiveValue(null)
        view.removeJavascriptInterface("BiltyAndroid")
        view.destroy()
        store.close()
        io.shutdown()
        super.onDestroy()
    }

    private companion object {
        const val APP_URL = "https://appassets.androidplatform.net/index.html"
        const val PICK_FILE = 41
        const val SAVE_FILE = 42
        const val DRIVE_AUTH = 43
        const val CREATE_BACKUP = 45
        const val OPEN_BACKUP = 46
    }
}
