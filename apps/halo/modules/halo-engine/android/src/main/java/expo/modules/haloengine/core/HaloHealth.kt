package expo.modules.haloengine.core

/** Halo's row in the app health share (appHealthShare('halo')); HaloHealthTest binds it to the contract fixture. Halo has no AI, so ai_source is always none. */
object HaloHealth {
  const val AUTHORITY = "com.haroon.halo.applink"
  const val PATH = "health"
  const val APP_ID = "halo"
  internal val COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")
  internal const val MAX_ROWS = 1

  /** accessibility is the Notch's switch: null when it is off because the person leaves it off, 0 when it was on before and is off now. */
  fun row(accessibility: Boolean?, listener: Boolean, lastSeenAt: Long?): Array<Any?> =
    arrayOf(APP_ID, accessibility?.let { if (it) 1 else 0 }, if (listener) 1 else 0, "none", lastSeenAt)
}
