package com.sudarshana.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.telephony.SmsManager
import android.webkit.WebSettings
import android.webkit.JavascriptInterface
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import com.sudarshana.app.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingGeolocationCallback: GeolocationPermissions.Callback? = null
    private var pendingGeolocationOrigin: String? = null

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val callback = pendingGeolocationCallback
        val origin = pendingGeolocationOrigin
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null

        if (callback != null && origin != null) {
            callback.invoke(origin, results.values.any { it }, false)
        }
    }

    private val smsPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler(
                "/assets/",
                WebViewAssetLoader.AssetsPathHandler(this)
            )
            .build()

        binding.webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        binding.webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        binding.webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (origin != ASSET_ORIGIN || callback == null) {
                    callback?.invoke(origin ?: "", false, false)
                    return
                }

                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false)
                    return
                }

                if (pendingGeolocationCallback != null) {
                    callback.invoke(origin, false, false)
                    return
                }

                pendingGeolocationCallback = callback
                pendingGeolocationOrigin = origin
                locationPermissionLauncher.launch(
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    )
                )
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.deny()
            }
        }

        binding.webView.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ) = assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                val url = uri.toString()

                return if (
                    url.startsWith("tel:") ||
                    url.startsWith("sms:") ||
                    url.startsWith("https://wa.me/") ||
                    url.startsWith("https://www.google.com/maps") ||
                    (uri.scheme == "https" && uri.host != "appassets.androidplatform.net")
                ) {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } else {
                    false
                }
            }
        }

        binding.webView.loadUrl("$ASSET_ORIGIN/assets/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (binding.webView.canGoBack()) {
                    binding.webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    private fun hasLocationPermission(): Boolean {
        val fineGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        val coarseGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        return fineGranted || coarseGranted
    }

    inner class AndroidBridge {
        private fun canSendSms(): Boolean {
            val smsGranted = ContextCompat.checkSelfPermission(
                this@MainActivity,
                Manifest.permission.SEND_SMS
            ) == PackageManager.PERMISSION_GRANTED

            if (!smsGranted) {
                runOnUiThread {
                    smsPermissionLauncher.launch(Manifest.permission.SEND_SMS)
                }
            }

            return smsGranted
        }

        private fun smsManager(): SmsManager {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                this@MainActivity.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
        }

        @JavascriptInterface
        fun sendSms(phone: String, message: String): String {
            if (!canSendSms()) {
                return "SMS permission is required. Please allow it and try again."
            }

            return try {
                val smsManager = smsManager()
                val parts = smsManager.divideMessage(message)
                smsManager.sendMultipartTextMessage(phone, null, parts, null, null)
                "OK"
            } catch (error: Exception) {
                error.message ?: "Unable to send SMS automatically."
            }
        }

        @JavascriptInterface
        fun sendBulkSms(recipientsCsv: String, message: String): String {
            if (!canSendSms()) {
                return "SMS permission is required. Please allow it and try again."
            }

            val recipients = recipientsCsv
                .split(",")
                .map { it.trim() }
                .filter { it.isNotEmpty() }

            if (recipients.isEmpty()) {
                return "No valid phone numbers found."
            }

            return try {
                val smsManager = smsManager()
                val parts = smsManager.divideMessage(message)
                recipients.forEach { phone ->
                    smsManager.sendMultipartTextMessage(phone, null, parts, null, null)
                }
                "OK"
            } catch (error: Exception) {
                error.message ?: "Unable to send SMS automatically."
            }
        }
    }

    companion object {
        private const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
    }
}
