package app.mmails.server

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Android Keystore wrapper for the database key.
 *
 * A non-exportable AES-256 key lives in the Keystore. The random 32-byte SQLCipher
 * key is encrypted with it and only the wrapped bytes are stored in private app
 * storage. Database keys never appear in SharedPreferences as plaintext, in logs
 * or in crash reports.
 */
object KeystoreVault {
    private const val KEY_ALIAS = "mmails.db.wrap.v1"
    private const val PREFS = "mmails.keystore"
    private const val DB_KEY = "wrapped-db-key"
    private const val DB_IV = "wrapped-db-iv"
    private const val GCM_TAG_BITS = 128

    private fun keyStore(): KeyStore =
        KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun wrappingKey(): SecretKey {
        val store = keyStore()
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build(),
        )
        return generator.generateKey()
    }

    private fun randomBytes(size: Int): ByteArray = ByteArray(size).also { SecureRandom().nextBytes(it) }

    /** Returns the 64-hex-character database key, creating and wrapping it on first run. */
    @Synchronized
    fun databaseKeyHex(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val storedKey = prefs.getString(DB_KEY, null)
        val storedIv = prefs.getString(DB_IV, null)

        if (storedKey != null && storedIv != null) {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                wrappingKey(),
                GCMParameterSpec(GCM_TAG_BITS, Base64.decode(storedIv, Base64.NO_WRAP)),
            )
            val plain = cipher.doFinal(Base64.decode(storedKey, Base64.NO_WRAP))
            return plain.joinToString("") { "%02x".format(it) }
        }

        val fresh = randomBytes(32)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, wrappingKey())
        val wrapped = cipher.doFinal(fresh)
        prefs.edit()
            .putString(DB_KEY, Base64.encodeToString(wrapped, Base64.NO_WRAP))
            .putString(DB_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .apply()
        return fresh.joinToString("") { "%02x".format(it) }
    }

    /** Per-launch local API token. Held in memory only. */
    fun newLaunchToken(): String = randomBytes(32).joinToString("") { "%02x".format(it) }
}
