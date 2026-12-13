package app.mmails.server

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInAccount
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import java.util.concurrent.Executors

/**
 * Native Google authorization, outside the WebView.
 *
 * The app never collects a Google password and never sees a client secret:
 * authorization runs through Play services (installed-app flow), which returns a
 * short-lived OAuth access token for the requested Gmail scopes. That token is
 * handed to the Rust backend over loopback and kept in memory only; it is never
 * written to disk, never logged and never exposed to page JavaScript.
 *
 * Gmail scopes requested:
 *   - https://www.googleapis.com/auth/gmail.modify  (read, label, archive, trash)
 *   - https://www.googleapis.com/auth/gmail.send    (send and drafts)
 *
 * Both are restricted scopes. Google requires verification and a CASA security
 * assessment before they work for users outside the test allowlist, and the
 * Android OAuth client must list this package name and the signing SHA-1.
 */
object GmailAuth {
    const val GMAIL_MODIFY = "https://www.googleapis.com/auth/gmail.modify"
    const val GMAIL_SEND = "https://www.googleapis.com/auth/gmail.send"

    private const val TAG = "GmailAuth"
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    fun options(webClientId: String): GoogleSignInOptions =
        GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestIdToken(webClientId)
            .requestScopes(Scope(GMAIL_MODIFY), Scope(GMAIL_SEND))
            .build()

    fun signInIntent(context: Context, webClientId: String): Intent? {
        if (webClientId.isBlank()) return null
        return GoogleSignIn.getClient(context, options(webClientId)).signInIntent
    }

    /**
     * Reads the authorization result, exchanges it for a Gmail access token and
     * pushes it to the local backend. The callback receives a status string.
     */
    fun handleActivityResult(
        context: Context,
        resultCode: Int,
        data: Intent?,
        callback: (String) -> Unit,
    ) {
        val task = GoogleSignIn.getSignedInAccountFromIntent(data)
        io.execute {
            val status = try {
                val account = task.getResult(ApiException::class.java)
                if (resultCode != Activity.RESULT_OK) {
                    "cancelled"
                } else if (account == null) {
                    "error"
                } else {
                    handoff(context, account)
                }
            } catch (error: ApiException) {
                Log.w(TAG, "Google sign-in failed with status ${error.statusCode}")
                if (error.statusCode == 12501) "cancelled" else "error"
            } catch (error: Exception) {
                Log.w(TAG, "Google sign-in failed: ${error.javaClass.simpleName}")
                "error"
            }
            main.post { callback(status) }
        }
    }

    private fun handoff(context: Context, account: GoogleSignInAccount): String {
        val email = account.email ?: return "error"
        val scope = "oauth2:$GMAIL_MODIFY $GMAIL_SEND"
        return try {
            val token = GoogleAuthUtil.getToken(context, account.account!!, scope)
            if (token.isNullOrBlank()) return "error"
            // GoogleAuthUtil tokens are valid for about an hour; the backend
            // treats the value as opaque and asks for a fresh one on 401.
            val expiresAt = System.currentTimeMillis() + 55 * 60 * 1000
            val pushed = TokenHandoff.pushToken(
                context = context,
                accessToken = token,
                expiresAt = expiresAt,
                email = email,
                displayName = account.displayName,
                avatarUrl = account.photoUrl?.toString(),
            )
            if (pushed) "signed_in" else "error"
        } catch (error: Exception) {
            Log.w(TAG, "could not obtain a Gmail access token: ${error.javaClass.simpleName}")
            "error"
        }
    }

    fun signOut(context: Context) {
        try {
            val options = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).requestEmail().build()
            GoogleSignIn.getClient(context, options).signOut()
        } catch (error: Exception) {
            Log.w(TAG, "sign-out failed: ${error.javaClass.simpleName}")
        }
    }

    fun handoffSignedOut(context: Context) {
        TokenHandoff.pushSignOut(context)
    }

    fun status(context: Context): String =
        try {
            if (GoogleSignIn.getLastSignedInAccount(context) != null) "signed_in" else "signed_out"
        } catch (_: Exception) {
            "signed_out"
        }
}
