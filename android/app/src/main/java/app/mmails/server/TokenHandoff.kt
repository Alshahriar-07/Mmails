package app.mmails.server

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Sends native credentials to the Rust backend over loopback only.
 *
 * The request carries the per-launch local token so the backend knows it comes
 * from the app process. The access token lives in Rust memory; no refresh token
 * exists in this design, because installed-app authorization returns
 * short-lived access tokens and Play services can re-issue one silently.
 */
object TokenHandoff {
    private const val TAG = "TokenHandoff"

    fun pushToken(
        context: Context,
        accessToken: String,
        expiresAt: Long,
        email: String,
        displayName: String?,
        avatarUrl: String?,
    ): Boolean {
        val body = JSONObject()
            .put("accessToken", accessToken)
            .put("expiresAt", expiresAt)
            .put("email", email)
            .put("displayName", displayName ?: JSONObject.NULL)
            .put("avatarUrl", avatarUrl ?: JSONObject.NULL)
            .toString()
        return post(context, "/api/auth/gmail-token", body)
    }

    fun pushSignOut(context: Context): Boolean = post(context, "/api/auth/logout", "{}")

    private fun post(context: Context, path: String, body: String): Boolean {
        val token = MMailsServer.launchToken() ?: return false
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL("${MMailsServer.LOOPBACK_ORIGIN}$path").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("X-MMails-Local-Token", token)
            }
            (connection.outputStream as OutputStream).use { it.write(body.toByteArray()) }
            val code = connection.responseCode
            if (code !in 200..299) Log.w(TAG, "handoff rejected with HTTP $code")
            code in 200..299
        } catch (error: Exception) {
            Log.w(TAG, "handoff failed: ${error.javaClass.simpleName}")
            false
        } finally {
            connection?.disconnect()
        }
    }
}
