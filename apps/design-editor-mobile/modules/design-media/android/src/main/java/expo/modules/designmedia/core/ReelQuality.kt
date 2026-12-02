package expo.modules.designmedia.core

// What a reel needs from Clean up: which photos are blurry or dark (the Clean up thresholds, never the owner's
// slider), and which copy or look-alike group a photo is in. Dismissals are ignored: "Not a mistake" in Clean up
// does not make a blurry photo sharp. Screenshots are not judged here.
data class ReelFlag(val id: Long, val blurry: Boolean, val dark: Boolean, val group: String?, val best: Boolean)

fun reelFlags(photos: List<CleanupPhoto>): List<ReelFlag> {
  val groups = cleanupGroups(photos, emptySet(), CleanupOptions())
  val blurry = groups.filter { it.kind == CleanupKind.BLURRY }.flatMapTo(HashSet()) { g -> g.members.map { it.id } }
  val dark = groups.filter { it.kind == CleanupKind.DARK }.flatMapTo(HashSet()) { g -> g.members.map { it.id } }
  val similar = HashMap<Long, Pair<String, Boolean>>()
  // Copies come first, so a photo in both a copy group and a look-alike group is named by its copy group.
  for (g in groups) if (g.kind == CleanupKind.COPIES || g.kind == CleanupKind.LOOKALIKES) {
    for (m in g.members) similar.putIfAbsent(m.id, g.key to m.best)
  }
  return photos.map { p -> ReelFlag(p.id, p.id in blurry, p.id in dark, similar[p.id]?.first, similar[p.id]?.second ?: false) }
}
