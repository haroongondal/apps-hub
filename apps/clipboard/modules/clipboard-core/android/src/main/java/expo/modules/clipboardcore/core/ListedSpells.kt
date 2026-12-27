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

  /** True when a clip copied at [stamp] was made while a listed app was in front. An open spell counts only while the service [watching] would have closed it. */
  fun covers(spells: List<Spell>, stamp: Long, watching: Boolean): Boolean =
    spells.any { stamp >= it.start && (it.end?.let { end -> stamp <= end } ?: watching) }

  fun encode(spells: List<Spell>): String = spells.joinToString(",") { "${it.start}-${it.end ?: ""}" }

  fun decode(raw: String?): List<Spell> = raw.orEmpty().split(',').mapNotNull { part ->
    val (start, end) = part.split('-', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
    Spell(start.toLongOrNull() ?: return@mapNotNull null, if (end.isEmpty()) null else end.toLongOrNull() ?: return@mapNotNull null)
  }
}
