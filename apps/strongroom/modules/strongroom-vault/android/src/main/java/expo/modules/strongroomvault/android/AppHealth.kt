package expo.modules.strongroomvault.android

import android.content.Context
import expo.modules.strongroomvault.core.ExpiryLink

// The `health` row (packages/app-link-contract, appHealthShare('strongroom')): no personal data, served whatever the expiry switch says.
// Strongroom fills through the autofill service, so accessibility and listener are null.
internal object AppHealth {
  internal const val PATH = ExpiryLink.HEALTH_PATH
  internal const val APP_ID = ExpiryLink.APP_ID
  internal val COLUMNS = ExpiryLink.HEALTH_COLUMNS
  private const val KEY = "lastSeenAt"

  // Written when the app opens or the autofill service starts; a query only reads it.
  fun beat(context: Context, now: Long = System.currentTimeMillis()) = VaultHolder.prefs(context).edit().putLong(KEY, now).apply()

  fun lastSeen(context: Context): Long? = VaultHolder.prefs(context).takeIf { it.contains(KEY) }?.getLong(KEY, 0L)

  fun row(lastSeenAt: Long?): Array<Any?> = ExpiryLink.healthRow(lastSeenAt)
}
