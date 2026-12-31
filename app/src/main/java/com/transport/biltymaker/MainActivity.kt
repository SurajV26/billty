package com.transport.biltymaker

import android.app.Activity
import android.content.ActivityNotFoundException
import android.app.job.JobScheduler
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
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
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var view: WebView
    private lateinit var store: BiltyStore
    private var picker: ValueCallback<Array<Uri>>? = null
    private var pendingPath: String? = null
    private val reportLock = Any()
    private var reportFile: File? = null
    private var reportSize = 0L
    private val io = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = BiltyStore(applicationContext)
        val scheduler = getSystemService(JobScheduler::class.java)
        listOf(1738, 1739, 1740, 1741).forEach(scheduler::cancel)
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
            if (action != "cache") {
                val directory = File(cacheDir, "pdfs/" + java.util.UUID.randomUUID())
                check(directory.mkdirs())
                val pdf = File(directory, name)
                atomicWrite(pdf, bytes)
                runOnUiThread {
                    if (action == "save") saveFile(pdf, "application/pdf") else sharePdf(pdf, action == "whatsapp")
                }
            }
            ""
        } catch (_: Exception) {
            "Could not prepare the PDF. Check available storage."
        }

        @JavascriptInterface
        fun exportBackup(name: String, raw: String): String = try {
            require(name.matches(Regex("Bilty_Backup_[0-9-]{10}\\.json")) && raw.length <= 32_000_000)
            val directory = File(cacheDir, "backups/" + java.util.UUID.randomUUID())
            check(directory.mkdirs())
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
        if (Build.VERSION.SDK_INT >= 29) {
            io.execute {
                val result = runCatching {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
                        put(MediaStore.MediaColumns.MIME_TYPE, mime)
                        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Transport Bilty Maker")
                        put(MediaStore.MediaColumns.IS_PENDING, 1)
                    }
                    val uri = checkNotNull(contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
                    try {
                        checkNotNull(contentResolver.openOutputStream(uri)).use { output ->
                            file.inputStream().use { input -> input.copyTo(output) }
                        }
                        values.clear()
                        values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                        contentResolver.update(uri, values, null, null)
                    } catch (error: Exception) {
                        contentResolver.delete(uri, null, null)
                        throw error
                    }
                }
                file.delete()
                file.parentFile?.takeIf { it != cacheDir }?.delete()
                runOnUiThread { message(if (result.isSuccess) "Saved in Downloads / Transport Bilty Maker." else "Could not save the file.") }
            }
            return
        }
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            type = mime
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_TITLE, file.name)
            putExtra(Intent.EXTRA_LOCAL_ONLY, true)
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
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Uses platform document intents")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == PICK_FILE) {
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
                    source.delete()
                    source.parentFile?.takeIf { it != cacheDir }?.delete()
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
    }
}
