package app.mmails.server

import android.content.Context
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.io.File

/**
 * Copies the bundled frontend from `assets/web` into private storage so the Rust
 * server can serve it from the loopback origin.
 *
 * The copy is stamped with the installed version code, so an app update replaces
 * stale assets and a normal launch does no work. A crash during the copy cannot
 * leave a half-written frontend: the new tree is written to a temporary
 * directory and swapped in.
 */
object AssetInstaller {
    private const val ASSET_ROOT = "web"
    private const val STAMP = "asset-version.txt"
    private const val TAG = "MMailsAssets"

    fun syncBundledWebAssets(context: Context) {
        val target = File(File(context.filesDir, "mmails"), "web")
        val stamp = File(target.parentFile, STAMP)
        val wanted = "${context.packageManager.getPackageInfo(context.packageName, 0).versionCode}"

        if (target.isDirectory && stamp.isFile && stamp.readText().trim() == wanted) {
            return
        }

        val staging = File(target.parentFile, "web.new")
        staging.deleteRecursively()
        staging.mkdirs()
        copyAssetDir(context, ASSET_ROOT, staging)

        target.deleteRecursively()
        if (!staging.renameTo(target)) {
            // Fall back to a direct copy when a rename is not possible.
            copyAssetDir(context, ASSET_ROOT, target)
            staging.deleteRecursively()
        }
        stamp.writeText(wanted)
        Log.i(TAG, "bundled frontend unpacked for version $wanted")
    }

    private fun copyAssetDir(context: Context, assetPath: String, destination: File) {
        val children = context.assets.list(assetPath) ?: emptyArray()
        if (children.isEmpty()) {
            // A file, not a directory.
            destination.parentFile?.mkdirs()
            context.assets.open(assetPath).use { input ->
                destination.outputStream().use { output -> input.copyTo(output) }
            }
            return
        }
        destination.mkdirs()
        for (child in children) {
            copyAssetDir(context, "$assetPath/$child", File(destination, child))
        }
    }

    /** Removes the unpacked frontend (local data reset). */
    fun clearUnpackedAssets(context: Context) {
        val root = File(context.filesDir, "mmails")
        File(root, "web").deleteRecursively()
        File(root, STAMP).delete()
    }

    /** Base64 of the bundled build marker, used by the settings screen. */
    fun bundledBuildId(context: Context): String = try {
        context.assets.open("$ASSET_ROOT/build-id.txt").use { input ->
            Base64.encodeToString(input.readBytes(), Base64.NO_WRAP)
        }
    } catch (_: Exception) {
        ""
    }

    fun handoffPayload(accessToken: String, expiresAt: Long, email: String, displayName: String?, avatarUrl: String?): String =
        JSONObject()
            .put("accessToken", accessToken)
            .put("expiresAt", expiresAt)
            .put("email", email)
            .put("displayName", displayName ?: JSONObject.NULL)
            .put("avatarUrl", avatarUrl ?: JSONObject.NULL)
            .toString()
}
