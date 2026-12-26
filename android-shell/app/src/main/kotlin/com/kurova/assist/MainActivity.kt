package com.kurova.assist

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.*;
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.kurova.assist.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var workerUrl: String = ""
    private val PIN_REQUEST_CODE = 1001
    private val PERMISSION_REQUEST_CODE = 1002
    private var fileChooserCallback: android.webkit.ValueCallback<android.net.Uri[]>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        loadWorkerUrl()
        setupWebViewClient()
        setupPermissionHandler()
        setupFileChooser()
        handleIntent(intent)
        checkVoiceLaunch()
    }

    private fun loadWorkerUrl() {
        val prefs = getSharedPreferences("kurova_prefs", MODE_PRIVATE)
        workerUrl = prefs.getString("worker_url", "").trim()
        if (workerUrl.isEmpty()) {
            workerUrl = "https://kurova-worker.your-user.cloudfront.net"
        }
    }

    private fun saveWorkerUrl(url: String) {
        val prefs = getSharedPreferences("kurova_prefs", MODE_PRIVATE)
        prefs.edit().putString("worker_url", url).apply()
    }

    private fun setupWebViewClient() {
        binding.webView.isEnabled = true
        binding.webView.settings.javaScriptEnabled = true
        binding.webView.settings.domStorageEnabled = true
        binding.webView.settings.supportMultipleWindows = true
        binding.webView.setHorizontalScrollBarEnabled(false)
        binding.webView.setVerticalScrollBarEnabled(false)
        binding.webView.setScrollBarStyle(View.SCROLLBARS_OUTSIDE_OVERLAY)
        binding.webView.webViewClient = object : WebViewClient() {

            override fun shouldOverrideUrlLoading(view: WebView?, request: Request): Boolean {
                val url = request.uri

                when {
                    url.startsWith("https://wa.me/") -> {
                        val phoneNumber = url.replace("https://wa.me/", "")
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        startActivity(intent)
                        return true
                    }
                    url.startsWith("whatsapp://") -> {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        startActivity(intent)
                        return true
                    }
                    url.startsWith("mailto:") -> {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        startActivity(intent)
                        return true
                    }
                    url.startsWith("tel:") -> {
                        val intent = Intent(Intent.ACTION_DIAL, Uri.parse(url))
                        startActivity(intent)
                        return true
                    }
                    url.startsWith("intent://") || url.startsWith("intent://") -> {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        startActivity(intent)
                        return true
                    }
                    else -> return false
                }
            }

            override fun onReceivedError(view: WebView?, request: Request?, error: WebViewError?) {
                Log.e("KUROVAWebView", "Loading error: ${error?.description}")
            }
        }
    }

    private fun setupPermissionHandler() {
        binding.webView.setWebChromeClient(object : WebChromeClient() {

            override fun onPermissionRequest(request: PermissionRequest) {
                val micGranted = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED
                val camGranted = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED

                if (micGranted && camGranted) {
                    request.grant(request.origin, listOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO))
                } else {
                    ActivityCompat.requestPermissions(
                        this@MainActivity,
                        listOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA),
                        PERMISSION_REQUEST_CODE
                    )
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePath: String?,
                fileChooserParams: ValueCallback<Uri[]>,
                fileChooserParams2: ValueCallback<Uri[]>
            ): Boolean {
                if (filePath != null) {
                    fileChooserParams2.onReceiveValue(arrayOf<Uri>())
                    return true
                }

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                    type = "image/*"
                }

                MainActivity.this.fileChooserCallback = fileChooserParams
                startActivityForResult(intent, 999)
                return true
            }

            override fun onPermissionRequest(
                ownerPackage: String?,
                permissions: Array<String>,
                callback: PermissionRequestCallback
            ) {
                callback.invoke(ownerPackage, permissions)
            }
        })
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)

        if (requestCode == 999 && resultCode == RESULT_OK && data != null) {
            fileChooserCallback?.onReceiveValue(arrayOf(data.data))
            fileChooserCallback = null
        } else if (requestCode == PERMISSION_REQUEST_CODE) {
            if (PackageManager.PERMISSION_GRANTED == PackageManager.PERMISSION_GRANTED) {
                binding.webView.setWebChromeClient(WebChromeClient())
            }
        }
    }

    private fun checkVoiceLaunch() {
        val intent = intent
        val action = intent.action

        if (action == "android.intent.action.ASSIST") {
            isVoiceLaunch = true
            val voiceUrl = if (workerUrl.contains("?")) {
                "$workerUrl&mode=voice"
            } else {
                "$workerUrl?mode=voice"
            }
            saveWorkerUrl(voiceUrl)
            binding.webView.loadUrl(voiceUrl)
        } else if (action == "android.media.action.VOICE_COMMAND") {
            isVoiceLaunch = true
            binding.webView.loadUrl("$workerUrl?mode=voice")
        } else {
            isVoiceLaunch = false
            binding.webView.loadUrl(workerUrl)
        }
    }

    private fun handleIntent(intent: Intent?) {
        if (intent == null) return
        val data = intent.data
        if (data == null) return
        val scheme = data.scheme
        val host = data.host

        when {
            scheme == "whatsapp" || host == "wa.me" -> {}
            scheme == "mailto" -> {}
            scheme == "tel" -> {}
            else -> binding.webView.loadUrl(data.toString())
        }
    }

    fun launchWhatsApp(phoneNumber: String) {
        val intent = Intent(Intent.ACTION_VIEW)
        val uri = Uri.parse("https://wa.me/${phoneNumber.replace("-", "").replace(" ", "").replace("(", "").replace(")", "")}")
        intent.data = uri
        if (intent.resolveActivity(packageManager) != null) {
            startActivity(intent)
        }
    }

    fun launchEmail(email: String, subject: String, body: String) {
        val intent = Intent(Intent.ACTION_SENDTO)
        intent.data = Uri.parse("mailto:$email")
        intent.putExtra(Intent.EXTRA_SUBJECT, subject)
        intent.putExtra(Intent.EXTRA_TEXT, body)
        if (intent.resolveActivity(packageManager) != null) {
            startActivity(intent)
        }
    }
}