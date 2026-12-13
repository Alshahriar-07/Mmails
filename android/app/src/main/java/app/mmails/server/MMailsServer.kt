package app.mmails.server

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * Kotlin side of the Rust local backend.
 *
 * The native library owns the database and the loopback HTTP server. This class
 * only decides when to start and stop it, and it never logs the database key or
 * the session token.
 */
object MMailsServer {
    const val PORT = 4000
    const val LOOPBACK_ORIGIN = "http://127.0.0.1:4000"

    @Volatile
    private var started = false

    @Volatile
    private var launchToken: String? = null

    private external fun nativeStart(filesDir: String, dbKeyHex: String, token: String, port: Int): String
    private external fun nativeStop()
    private external fun nativeIsRunning(): Boolean

    /** Starts the backend. Returns null on success, or a message for the UI. */
    @Synchronized
    fun start(context: Context): String? {
        if (started && nativeIsRunning()) return null

        val root = File(context.filesDir, "mmails").apply { mkdirs() }
        val assets = File(root, "web")

        val dbKey = KeystoreVault.databaseKeyHex(context)
        val token = KeystoreVault.newLaunchToken()
        launchToken = token

        val payload = try {
            nativeStart(root.absolutePath, dbKey, token, PORT)
        } catch (error: UnsatisfiedLinkError) {
            Log.e(TAG, "Rust library is missing for this ABI")
            return "The local backend library is missing for this device."
        }

        val json = JSONObject(payload)
        if (!json.optBoolean("ok")) {
            started = false
            return json.optString("error", "The local backend did not start.")
        }

        started = true
        return null
    }

    @Synchronized
    fun stop() {
        if (!started) return
        nativeStop()
        started = false
        launchToken = null
    }

    /**
     * Per-launch token. The activity puts it in an HttpOnly cookie for the
     * loopback origin; page JavaScript never receives it.
     */
    fun launchToken(): String? = launchToken

    private const val TAG = "MMailsServer"
}
