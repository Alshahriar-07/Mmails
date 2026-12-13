package app.mmails

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import app.mmails.server.AssetInstaller
import app.mmails.server.GmailAuth
import app.mmails.server.MMailsServer
import app.mmails.server.TokenHandoff
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Single-activity WebView shell.
 *
 * The page is served by the bundled Rust backend from http://127.0.0.1:4000, so
 * the frontend and the API share one loopback origin.
 *
 * Startup sequence: copy bundled assets -> start the Rust backend (encrypted
 * database + loopback server) -> wait for readiness -> load the WebView. The
 * WebView is never shown before the backend answers, and every failure shows a
 * readable native screen with a retry action instead of a blank page.
 *
 * The local API token is delivered as an HttpOnly, SameSite=Strict cookie so the
 * WebView sends it automatically and page JavaScript cannot read it. The only
 * JavaScript bridge is a narrow auth trigger that returns a status string; it
 * never returns the token or any Google credential.
 */
class MmailsActivity : ComponentActivity() {
    private var webView: WebView? = null
    private var startupError: String? = null
    private lateinit var signInLauncher: ActivityResultLauncher<Intent>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        signInLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            GmailAuth.handleActivityResult(this, result.resultCode, result.data) { status ->
                runOnUiThread { postAuthStatus(status) }
            }
        }

        showStartup()
        startBackend()
    }

    private fun startBackend() {
        lifecycleScope.launch {
            val error = withContext(Dispatchers.IO) {
                try {
                    AssetInstaller.syncBundledWebAssets(applicationContext)
                } catch (problem: Exception) {
                    return@withContext "The bundled interface could not be unpacked: ${problem.message}"
                }
                MMailsServer.start(applicationContext)
            }

            if (error != null) {
                startupError = error
                showFailure(error)
            } else {
                startupError = null
                showWebView()
            }
        }
    }

    private fun showStartup() {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFF07080C.toInt())
            setPadding(72, 72, 72, 72)
        }
        layout.addView(TextView(this).apply {
            text = getString(R.string.startup_title)
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 20f
            gravity = Gravity.CENTER
        })
        layout.addView(TextView(this).apply {
            text = getString(R.string.startup_body)
            setTextColor(0x99FFFFFF.toInt())
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 0)
        })
        setContentView(layout)
    }

    private fun showFailure(message: String) {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFF07080C.toInt())
            setPadding(72, 72, 72, 72)
        }
        layout.addView(TextView(this).apply {
            text = getString(R.string.startup_failed_title)
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 20f
            gravity = Gravity.CENTER
        })
        layout.addView(TextView(this).apply {
            text = message
            setTextColor(0x99FFFFFF.toInt())
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 32)
        })
        layout.addView(Button(this).apply {
            text = getString(R.string.startup_retry)
            setOnClickListener {
                showStartup()
                MMailsServer.stop()
                startBackend()
            }
        })
        layout.addView(Button(this).apply {
            text = getString(R.string.startup_quit)
            setOnClickListener { finish() }
        })
        setContentView(layout)
    }

    private fun showWebView() {
        val view = webView ?: buildWebView()
        if (view.parent == null) setContentView(view)
        installCookie()
        view.loadUrl(MMailsServer.LOOPBACK_ORIGIN)
    }

    private fun buildWebView(): WebView {
        val view = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(0xFF07080C.toInt())
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = false
                allowFileAccess = false
                allowContentAccess = false
                allowFileAccessFromFileURLs = false
                allowUniversalAccessFromFileURLs = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                mediaPlaybackRequiresUserGesture = true
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                cacheMode = WebSettings.LOAD_DEFAULT
                safeBrowsingEnabled = true
                userAgentString = "${settings.userAgentString} MMailsAndroid/1.0"
            }
            webViewClient = LoopbackClient()
            addJavascriptInterface(AuthBridge(), "MMailsAuth")
        }
        webView = view
        return view
    }

    /** HttpOnly cookie: attached to loopback /api calls, unreadable by scripts. */
    private fun installCookie() {
        val token = MMailsServer.launchToken() ?: return
        CookieManager.getInstance().setCookie(
            MMailsServer.LOOPBACK_ORIGIN,
            "mmails_local=$token; Path=/; HttpOnly; SameSite=Strict",
        )
        CookieManager.getInstance().flush()
    }

    private inner class LoopbackClient : WebViewClient() {
        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            super.onPageStarted(view, url, favicon)
            // Only platform facts are handed to the page. No token, no credentials.
            view.evaluateJavascript(
                "window.MMailsNative = { platform: 'android', serverUrl: '${MMailsServer.LOOPBACK_ORIGIN}' };" +
                    "window.dispatchEvent(new Event('mmails-native-ready'));",
                null,
            )
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (url.host == "127.0.0.1" || url.host == "localhost") return false
            // Anything else opens outside the app, never inside the WebView.
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())))
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    /**
     * Narrow bridge for the native Google flow. Returns a status string only:
     * "started", "unconfigured", "signed_out" or "error".
     */
    private inner class AuthBridge {
        @JavascriptInterface
        fun signIn(): String {
            if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isBlank()) return "unconfigured"
            Handler(Looper.getMainLooper()).post { launchSignIn() }
            return "started"
        }

        @JavascriptInterface
        fun signOut(): String {
            GmailAuth.signOut(this@MmailsActivity)
            lifecycleScope.launch {
                withContext(Dispatchers.IO) {
                    GmailAuth.handoffSignedOut(this@MmailsActivity)
                }
                postAuthStatus("signed_out")
            }
            return "signed_out"
        }

        @JavascriptInterface
        fun status(): String = GmailAuth.status(this@MmailsActivity)

        @JavascriptInterface
        fun configured(): Boolean = BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank()
    }

    private fun launchSignIn() {
        val intent = GmailAuth.signInIntent(this, BuildConfig.GOOGLE_WEB_CLIENT_ID)
        if (intent == null) {
            postAuthStatus("unconfigured")
            return
        }
        signInLauncher.launch(intent)
    }

    private fun postAuthStatus(status: String) {
        webView?.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('mmails-auth', { detail: ${'"'}$status${'"'} }));",
            null,
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // The loopback backend is the only entry point; a stray deep link is
        // handed to the browser instead of the WebView.
        intent.data?.let { uri ->
            if (uri.host != "127.0.0.1" && uri.host != "localhost") {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: Exception) {
                }
            }
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            webView?.destroy()
            webView = null
            MMailsServer.stop()
        }
        super.onDestroy()
    }
}
