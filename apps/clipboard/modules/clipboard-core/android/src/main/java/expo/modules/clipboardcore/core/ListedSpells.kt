package expo.modules.clipboardcore.core

/**
 * When a never-save app was in front. The service does not see every copy (a keyboard's Ctrl+C, some apps' own buttons), and the read when
 * Clipboard opens cannot tell which app a clip came from. The clipboard does say when it was copied, so a copy made while a listed app was in
 * front is refused by its time. Only times are kept, never an app name or a clip.
 */
object ListedSpells {
  /** [end] is null while the app is still in front. */
  data class Spell(val start: Long, val end: Long?)

  /** The clipboard holds one clip, so only the recent spells can matter. */
  const val KEEP = 20

  /** The spells after an app came to the front at [now]; [listed] says whether it is on the never-save list. */
  fun note(spells: List<Spell>, listed: Boolean, now: Long): List<Spell> {
    val open = spells.lastOrNull()?.end == null && spells.isNotEmpty()
    return when {
      listed && !open -> (spells + Spell(now, null)).takeLast(KEEP)
      !listed && open -> spells.dropLast(1) + spells.last().copy(end = now)
      else -> spells
    }
  }

  /**
   * Whether a window change means a listed app is in front (true), another app is (false), or nothing certain (null: the spell stays as it is).
   * A keyboard or an overlay of another app sends window events too, so only the [active] app's own window ends a spell; an event from a
   * listed app starts one even when its window cannot be read.
   */
  fun listedInFront(event: String?, active: String?, own: String, listed: (String) -> Boolean): Boolean? = when {
    event != null && listed(event) -> true
    active == null || active == own -> null
    else -> listed(active)
  }

  /** True when a clip copied at [stamp] was made while a listed app was in front. */
  fun covers(spells: List<Spell>, stamp: Long): Boolean = spells.any { stamp >= it.start && stamp <= (it.end ?: Long.MAX_VALUE) }

  fun encode(spells: List<Spell>): String = spells.joinToString(",") { "${it.start}-${it.end ?: ""}" }

  fun decode(raw: String?): List<Spell> = raw.orEmpty().split(',').mapNotNull { part ->
    val (start, end) = part.split('-', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
    Spell(start.toLongOrNull() ?: return@mapNotNull null, if (end.isEmpty()) null else end.toLongOrNull() ?: return@mapNotNull null)
  }
}
