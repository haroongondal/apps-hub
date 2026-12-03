package expo.modules.storeinstaller.core

/**
 * ST2 (Wave 26): which installed app Store's "Open" button may start. Only a package in Store's own sibling table (never one
 * the JS or the manifest names on its own) and never Store itself. AppLinkTarget.trustedActivity checks the signer next.
 */
object Launch {
  fun allowed(packageName: String, known: Collection<String>, self: String): Boolean =
    packageName.isNotEmpty() && packageName != self && packageName in known
}
