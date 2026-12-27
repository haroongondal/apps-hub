package expo.modules.strongroomvault.core

/**
 * What the link prompt may show: a package name or a registrable domain, never an app label or page title the requester chose.
 * [mayTie] is false for a kept old password: it can be filled once, but saved for the site it would stand beside its own login.
 */
data class LinkPrompt(val pkg: String?, val domain: String?, val installedFromFile: Boolean, val refusal: String?, val mayTie: Boolean = true) {
  companion object {
    private const val SAME_PACKAGE_OTHER_CERT =
      "This app has the same name as the saved one but a different signature. It may be fake. Strongroom won't fill it."
    private const val INSECURE_PAGE = "This page isn't secure (http). Strongroom won't fill a login saved for the secure site."
    private val STORES = setOf("com.android.vending", "com.haroon.store", "org.fdroid.fdroid", "com.xiaomi.mipicks", "com.xiaomi.market")

    // An allowlist, so an installer we don't know (an OEM package installer, a file manager) still shows the warning.
    fun installedFromFile(installer: String?): Boolean = installer == null || installer !in STORES

    /** Who asks, with no refusal: what a card fill shows, since cards aren't tied to an app or site. */
    fun of(r: Requester, installedFromFile: Boolean): LinkPrompt = when (r) {
      is Requester.App -> LinkPrompt(r.id.pkg, r.reportedDomain, installedFromFile, null)
      is Requester.Web -> LinkPrompt(null, Matching.registrableDomain(r.site.host) ?: Matching.normalizeHost(r.site.host), false, null)
    }

    fun build(login: Entry.Login, r: Requester, installedFromFile: Boolean, kept: Boolean = false): LinkPrompt = of(r, installedFromFile).copy(
      refusal = when (r) {
        is Requester.App -> SAME_PACKAGE_OTHER_CERT.takeIf { login.holdsPackageWithOtherCert(r.id) }
        is Requester.Web -> INSECURE_PAGE.takeIf { login.holdsHttpsSiteFor(r.site) }
      },
      mayTie = !kept,
    )
  }
}
