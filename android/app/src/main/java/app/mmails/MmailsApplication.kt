package app.mmails

import android.app.Application

/**
 * The Rust backend is started by the activity, not here, so a background
 * process never opens the encrypted database before a user is present.
 */
class MmailsApplication : Application()
