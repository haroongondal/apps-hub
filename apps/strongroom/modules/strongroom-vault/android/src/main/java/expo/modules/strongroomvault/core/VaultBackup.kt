package expo.modules.strongroomvault.core

/** The vault side of the sealed backup file: the MAC key, and the checks a file must pass before anything is written. */
object VaultBackup {
  private const val MAC_LABEL = "strongroom/v1/backup-mac"

  fun write(headerJson: String, records: Map<String, ByteArray>, vaultKey: ByteArray): ByteArray {
    val k = Crypto.hkdf(vaultKey, MAC_LABEL)
    try {
      return BackupFormat.encode(headerJson, records, k)
    } finally {
      k.fill(0)
    }
  }

  /** Whether opening [b] needs the account key too; throws BackupError.DAMAGED for a header Strongroom can't read. */
  fun needsAccountKey(b: Backup): Boolean = header(b).accountKey

  /**
   * The vault key (a copy the caller zeroes) when [password], plus [accountKey] for a header that needs one, opens [b] and its MAC checks
   * out. A record that doesn't open on this version (a newer kind of entry) is not damage: like the vault itself, the restore keeps it
   * unchanged and counts it. Null for a wrong password or account key. Throws BackupError.DAMAGED for a file that was changed,
   * AccountKeyRequired when the header needs an account key and none was given, and KdfOutOfRange for settings outside what Strongroom allows.
   */
  fun open(b: Backup, password: CharArray, accountKey: ByteArray?): ByteArray? {
    val h = header(b)
    val opened = VaultFormat.openWithPassword(h, password, accountKey.takeIf { h.accountKey }) ?: return null
    opened.loginToken.fill(0)
    opened.readToken.fill(0)
    val k = opened.vaultKey
    try {
      val macKey = Crypto.hkdf(k, MAC_LABEL)
      val macOk = try {
        BackupFormat.macMatches(b, macKey)
      } finally {
        macKey.fill(0)
      }
      if (!macOk) throw BackupError(BackupError.DAMAGED)
      return k
    } catch (e: Throwable) {
      k.fill(0)
      throw e
    }
  }

  private fun header(b: Backup): Header = Header.fromJson(b.headerJson) ?: throw BackupError(BackupError.DAMAGED)
}
