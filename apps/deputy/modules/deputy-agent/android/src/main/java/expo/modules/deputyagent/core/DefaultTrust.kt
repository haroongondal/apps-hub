package expo.modules.deputyagent.core

/** PRD FR-4 defaults, before the owner changes any app on the Apps screen. */
object DefaultTrust {
  /** A stock broker's app; its package name holds no money word. Deputy only ever reads it (Policy.broker), whatever is set on the Apps screen. */
  const val BROKER = "com.catalyst.nxgeclear"

  /**
   * Whether an element is that app's: the one test for Policy and the loop. (A finger is never drawn while that app shows: DeviceRules.touch.)
   * An element that Android gives no app counts as its as long as that app is anywhere on the screen ([Screen.apps]).
   */
  fun brokers(pkg: String?, onScreen: Set<String>) = pkg == BROKER || pkg.isNullOrEmpty() && BROKER in onScreen

  private val BLOCKED = setOf(
    "com.haroon.store", "com.haroon.strongroom",
    // Its clips and saved texts, such as account numbers, must never leave the phone.
    "com.haroon.clipboard",
    // It holds the AI keys, and Jarvis's card shows what the owner asked.
    "com.haroon.aihub",
    "com.android.packageinstaller", "com.google.android.packageinstaller", "com.miui.packageinstaller",
    "com.x8bit.bitwarden", "com.bitwarden.authenticator", "com.agilebits.onepassword", "com.lastpass.lpandroid",
    "com.dashlane", "proton.android.pass", "keepass2android.keepass2android", "com.kunzisoft.keepass.free",
    "com.kunzisoft.keepass.libre", "com.google.android.apps.authenticator2", "com.azure.authenticator",
    "com.authy.authy", "com.beemdevelopment.aegis", "org.fedorahosted.freeotp",
  )
  private val MONEY = setOf(
    "com.revolut.revolut", "com.transferwise.android", "com.robinhood.android", "com.etoro.openbook",
    "com.binance.dev", "com.coinbase.android", "com.google.android.apps.nbu.paisa.user",
    // The owner's bank and fund apps (phone, 2026-10-30): AL Habib Mobile, Al Ameen Funds, UBL Smart Savings, Al Meezan.
    "com.ofss.digx.mobile.obdx.bahl", "com.ublfm.alameen", "com.ublfm.smartsavings", "co.ibex.almeezan",
    BROKER,
  )
  // shortcut: banks are guessed from package-name words; the owner's own banks may need setting by hand on the Apps screen.
  // Left out because they sit inside ordinary apps' names: "stock" (shutterstock), "psx" (epsxe), "trade" (trademe), "share" (fileshare).
  private val MONEY_WORDS = listOf("bank", "wallet", "pay", "invest", "broker", "trading", "finance", "crypto", "securities")

  fun level(pkg: String, self: String): TrustLevel = when {
    pkg == self || pkg in BLOCKED -> TrustLevel.BLOCKED
    pkg in MONEY || pkg.split('.').any { seg -> MONEY_WORDS.any { seg.contains(it) } } -> TrustLevel.READ_ONLY
    else -> TrustLevel.STANDARD
  }
}
