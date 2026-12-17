package expo.modules.opentunnelnative.firewall

import android.content.ContentResolver
import android.provider.Settings

/** The phone's Private DNS setting, read from `Settings.Global`. Reading it needs no permission. */
object PrivateDns {

  /**
   * As Android resolves it: an unset or empty mode falls back to `private_dns_default_mode` (a carrier or the
   * maker can set it, to off for example), and when that is unset too the mode is opportunistic, shown as Automatic.
   */
  fun mode(value: String?, defaultValue: String? = null): String =
    when (value.takeUnless { it.isNullOrEmpty() } ?: defaultValue) {
      "off" -> "off"
      "hostname" -> "strict"
      else -> "automatic"
    }

  /** The strict-mode hostname without surrounding spaces; none in the other modes or when it is blank. */
  fun provider(mode: String, specifier: String?): String? =
    if (mode == "strict") specifier?.trim()?.takeIf { it.isNotEmpty() } else null

  fun read(resolver: ContentResolver): Map<String, Any?> {
    val mode = mode(
      Settings.Global.getString(resolver, "private_dns_mode"),
      Settings.Global.getString(resolver, "private_dns_default_mode"),
    )
    val provider = provider(mode, if (mode == "strict") Settings.Global.getString(resolver, "private_dns_specifier") else null)
    return mapOf("mode" to mode, "provider" to provider)
  }
}
