package expo.modules.audiochunks.core

import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.Locale
import java.util.Random

object ShareRules {
  const val INBOX_DIR = "shared-inbox"
  const val MAX_ITEMS = 10
  const val MAX_ITEM_BYTES = 100L * 1024 * 1024
  const val MAX_SHARE_BYTES = 250L * 1024 * 1024
  const val MAX_TEXT = 100_000
  const val MAX_SUBJECT = 500
  const val HEAD_BYTES = 32
  private const val MAX_NAME = 120
  private val HEIF = setOf("heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1")

  const val ACTION_SEND = "android.intent.action.SEND"
  const val ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE"
  const val ACTION_VIEW = "android.intent.action.VIEW"

  // SEND and SEND_MULTIPLE come from a share sheet; VIEW is "Open with" on a PDF. Every other action is refused.
  fun acceptsAction(action: String?): Boolean = action == ACTION_SEND || action == ACTION_SEND_MULTIPLE || action == ACTION_VIEW

  // Where each action carries its files: SEND one EXTRA_STREAM, SEND_MULTIPLE a list of them, VIEW the intent's data only.
  fun <T : Any> streams(action: String?, single: () -> T?, multiple: () -> List<T?>?, data: () -> T?): List<T> = when (action) {
    ACTION_SEND -> listOfNotNull(single())
    ACTION_SEND_MULTIPLE -> multiple().orEmpty().filterNotNull()
    ACTION_VIEW -> listOfNotNull(data())
    else -> emptyList()
  }

  // An opened file is only that file: text or a subject the opening app adds is not read.
  fun readsText(action: String?): Boolean = action == ACTION_SEND || action == ACTION_SEND_MULTIPLE

  fun sniff(b: ByteArray): String {
    fun u(i: Int) = if (i < b.size) b[i].toInt() and 0xFF else -1
    fun at(i: Int, s: String) = b.size >= i + s.length && s.indices.all { u(i + it) == s[it].code }
    return when {
      at(0, "%PDF-") -> "pdf"
      u(0) == 0xFF && u(1) == 0xD8 && u(2) == 0xFF -> "jpeg"
      at(0, "\u0089PNG\r\n\u001a\n") -> "png"
      at(0, "RIFF") && at(8, "WEBP") -> "webp"
      at(0, "RIFF") && at(8, "WAVE") -> "wav"
      at(0, "GIF8") -> "gif"
      at(0, "OggS") -> "ogg"
      at(0, "fLaC") -> "flac"
      at(0, "#!AMR") -> "amr"
      u(0) == 0x1A && u(1) == 0x45 && u(2) == 0xDF && u(3) == 0xA3 -> "webm"
      at(4, "ftyp") && b.size >= 12 -> brand(String(b, 8, 4, Charsets.ISO_8859_1))
      at(0, "ID3") -> "mp3"
      // Both start with a run of 1 bits; the two layer bits tell them apart: 00 is AAC in ADTS, 01 is MPEG Layer III.
      u(0) == 0xFF && (u(1) and 0xF6) == 0xF0 -> "aac"
      u(0) == 0xFF && (u(1) and 0xE6) == 0xE2 -> "mp3"
      else -> "unknown"
    }
  }

  private fun brand(major: String) = when {
    major.startsWith("3g") -> "3gp"
    major in HEIF -> "heic"
    major == "qt  " || major == "avif" || major == "crx " -> "unknown"
    else -> "mp4"
  }

  fun displayName(raw: String?): String {
    val base = (raw ?: "").substringAfterLast('/').substringAfterLast('\\')
      .filter { !Character.isISOControl(it) && it !in '‪'..'‮' && it !in '⁦'..'⁩' }
      .trim().trimStart('.').trim()
    if (base.isEmpty()) return "Shared file"
    return if (base.codePointCount(0, base.length) <= MAX_NAME) base else base.substring(0, base.offsetByCodePoints(0, MAX_NAME))
  }

  // file:// (or any scheme but content://) could point Nexus at its own private files.
  fun allowedScheme(scheme: String?): Boolean = scheme.equals("content", ignoreCase = true)

  // Nexus copies in its own process, so its own providers and its own storage must never be the source.
  fun sourceAllowed(
    scheme: String?,
    authority: String?,
    host: String?,
    ownAuthorities: Collection<String>,
    ownPackage: String,
    resolvedPackage: String?,
    realPath: String?,
    ownDirs: Collection<String>,
  ): Boolean {
    if (!allowedScheme(scheme)) return false
    // ContentResolver strips a "0@" user-id prefix when it resolves, so '@' or a ':' port could slip past the checks below.
    if (authority.isNullOrEmpty() || '@' in authority || ':' in authority || host.isNullOrEmpty()) return false
    val asked = authority.lowercase(Locale.ROOT)
    if (ownAuthorities.any { it.trim().lowercase(Locale.ROOT) == asked }) return false
    if (resolvedPackage == ownPackage) return false
    if (realPath == null || !realPath.startsWith("/")) return true
    val path = File(realPath).normalize().path
    return ownDirs.filter { it.startsWith("/") }.map { File(it).normalize().path.trimEnd('/') }.none { dir ->
      dir.isNotEmpty() && (path == dir || path.startsWith("$dir/"))
    }
  }

  /** The most one file may copy: 100 MB, or what is left of the share's 250 MB when that is less. */
  fun itemCap(shareLeft: Long): Long = shareLeft.coerceIn(0L, MAX_ITEM_BYTES)

  /**
   * Why a file over its cap is refused: its own size, or only what was left of the share. The size the sending app
   * reported comes first, so a file over 100 MB is called that even when the share had less left; without one, the cap decides.
   */
  fun tooBigReason(cap: Long, reportedSize: Long? = null): String = when {
    reportedSize != null && reportedSize > MAX_ITEM_BYTES -> "too-big"
    cap < MAX_ITEM_BYTES -> "share-too-big"
    else -> "too-big"
  }

  /**
   * Copies a share's items in order, each under its own cap: 100 MB, or what the files copied before it left of the share's
   * 250 MB. A share of more than 10 items copies nothing (the screen says so from the count). `copy` gets the item's index
   * and cap and returns what it wrote, and `sizeOf` reads the bytes kept from that: 0 for a refused item.
   */
  fun <T, R> copyEach(items: List<T>, sizeOf: (R) -> Long, copy: (index: Int, item: T, cap: Long) -> R): List<R> {
    if (items.size > MAX_ITEMS) return emptyList()
    var budget = MAX_SHARE_BYTES
    return items.mapIndexed { i, item -> copy(i, item, itemCap(budget)).also { budget -= sizeOf(it) } }
  }

  fun copyCapped(input: InputStream, output: OutputStream, cap: Long): Long {
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
      val n = input.read(buffer)
      if (n < 0) return total
      total += n
      if (total > cap) return -1
      output.write(buffer, 0, n)
    }
  }

  fun inboxId(nowMs: Long, random: Random): String =
    nowMs.toString(36) + "-" + (1..8).map { "0123456789abcdefghijklmnopqrstuvwxyz"[random.nextInt(36)] }.joinToString("")

  fun truncate(text: CharSequence?, max: Int): String? = text?.toString()?.let { if (it.length > max) it.substring(0, max) else it }
}
