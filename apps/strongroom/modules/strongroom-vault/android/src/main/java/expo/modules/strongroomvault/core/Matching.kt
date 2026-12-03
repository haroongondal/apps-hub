package expo.modules.strongroomvault.core

import java.util.Locale
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

sealed interface Requester {
  /** reportedDomain: the registrable domain (else the normalized host) a non-browser app reported as its webDomain; null if none. */
  data class App(val id: AppId, val reportedDomain: String?) : Requester

  data class Web(val site: Site) : Requester
}

object Matching {
  private val LABELS = Regex("[a-z0-9_-]+(\\.[a-z0-9_-]+)*")
  private val IPV6 = Regex("\\[[0-9a-f.]*:[0-9a-f:.]*\\]")
  private val PORT = Regex("[0-9]{1,5}")
  private val NUMERIC_LABEL = Regex("[0-9]+|0x[0-9a-f]*")
  // The phone once read hosts with IDNA2003, which maps these where browsers (UTS 46) keep them; such hosts still match nothing, here and there.
  private val IDNA_DEVIATIONS = setOf('\u00df', '\u1e9e', '\u03c2', '\u200c', '\u200d')
  private val URL = Regex("(https?)://([^/?#\\\\]*)(?:[/?#\\\\].*)?", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))

  fun normalizeHost(host: String): String? {
    val end = if (host.startsWith("[")) host.indexOf(']') + 1 else host.indexOf(':').let { if (it < 0) host.length else it }
    if (end <= 0) return null
    val name = host.substring(0, end)
    val rest = host.substring(end)
    val port = when {
      rest.isEmpty() -> null
      rest.startsWith(":") && PORT.matches(rest.substring(1)) && rest.substring(1).toInt() in 1..65535 -> rest.substring(1).toInt().toString()
      else -> return null
    }
    val normalized = (if (name.startsWith("[")) name.lowercase(Locale.ROOT).takeIf { IPV6.matches(it) } else dnsName(name)) ?: return null
    return if (port == null) normalized else "$normalized:$port"
  }

  fun registrableDomain(host: String): String? {
    val name = normalizeHost(host)?.substringBefore(':') ?: return null
    if (name.startsWith("[") || NUMERIC_LABEL.matches(name.substringAfterLast('.'))) return null
    return PublicSuffix.registrableDomain(name)
  }

  fun siteFromUrl(url: String): Site? {
    val m = URL.matchEntire(url.trim()) ?: return null
    return site(m.groupValues[1].equals("https", ignoreCase = true), m.groupValues[2].substringAfterLast('@'))
  }

  fun requester(pkg: String, certSha256: String?, webDomain: String?, webScheme: String?, browsers: Set<AppId>): Requester? {
    val id = try {
      AppId(pkg, certSha256 ?: return null)
    } catch (e: IllegalArgumentException) {
      return null
    }
    val scheme = webScheme?.lowercase(Locale.ROOT)
    if (scheme != null && scheme != "http" && scheme != "https") return null
    val domain = webDomain?.takeIf { it.isNotEmpty() }
    if (id in browsers) return domain?.let { site(scheme == "https", it) }?.let { Requester.Web(it) }
    return Requester.App(id, domain?.let { registrableDomain(it) ?: normalizeHost(it) ?: return null })
  }

  fun matches(sites: List<Site>, apps: List<AppLink>, r: Requester): Boolean = matcher(r)(sites, apps)

  fun matches(login: Entry.Login, r: Requester): Boolean = matches(login.sites, login.apps, r)

  /** The one predicate: autofill, the match index and the unlock screen's re-check (through matches) all go through it. Build it once per request: the requester's host is normalized and looked up once, not once per saved site. */
  fun matcher(r: Requester): (sites: List<Site>, apps: List<AppLink>) -> Boolean = when (r) {
    is Requester.App -> { _, apps -> apps.any { it.app == r.id && it.domain == r.reportedDomain } }
    is Requester.Web -> webMatcher(r.site)
  }

  fun needsHostLabel(site: Site): Boolean {
    val host = normalizeHost(site.host) ?: return true
    return registrableDomain(host) == null || host.substringBefore(':').endsWith(".local")
  }

  private fun webMatcher(requested: Site): (List<Site>, List<AppLink>) -> Boolean {
    val b = normalizeHost(requested.host) ?: return { _, _ -> false }
    val rb = lazy { registrableDomain(b) } // the PSL lookup can throw (list missing), so only once a saved site gets that far, as before
    return { sites, _ -> sites.any { siteMatches(it, requested.https, b, rb) } }
  }

  private fun siteMatches(saved: Site, requestedHttps: Boolean, b: String, requestedDomain: Lazy<String?>): Boolean {
    if (saved.https && !requestedHttps) return false
    val a = normalizeHost(saved.host) ?: return false
    val ra = registrableDomain(a)
    val rb = requestedDomain.value
    return if (ra != null && rb != null) ra == rb else ra == null && rb == null && a == b
  }

  private fun site(https: Boolean, hostAndPort: String): Site? =
    normalizeHost(hostAndPort)?.let { Site(https, it.removeSuffix(if (https) ":443" else ":80")) }

  /**
   * The extension's dnsName: the host as `new URL("http://" + name)` reads it (Idna.host, the browser's rules), then only
   * lowercase ASCII labels of letters, digits, '_' and '-', at most 253 characters and 63 per label. One trailing dot is dropped.
   */
  private fun dnsName(name: String): String? {
    if (name.any { it in IDNA_DEVIATIONS }) return null
    val bare = name.removeSuffix(".")
    if (bare.isEmpty() || bare.any { it in JS_SPACE || it in "/\\?#@:%[]" }) return null
    // The URL parser drops C0 controls and spaces from the end of its input before it reads the host.
    val ascii = Idna.host(bare.trimEnd { it <= ' ' })?.lowercase(Locale.ROOT) ?: return null
    return ascii.takeIf { LABELS.matches(it) && it.length <= 253 && it.split('.').all { l -> l.length <= 63 } }
  }

  /** JavaScript's \s, which the extension refuses in a host before it asks the URL parser. */
  private const val JS_SPACE = "\t\n\u000B\u000C\r \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF"
}

internal fun Entry.Login.holdsPackageWithOtherCert(id: AppId): Boolean =
  apps.any { it.app.pkg == id.pkg && it.app.certSha256 != id.certSha256 }

/** An http page this login would fill if it were https: filling or linking it would send the secure site's password over http. */
internal fun Entry.Login.holdsHttpsSiteFor(site: Site): Boolean =
  !site.https && Matching.matches(sites.filter { it.https }, emptyList(), Requester.Web(site.copy(https = true)))

internal fun Requester.toJson(): JsonObject = buildJsonObject {
  when (this@toJson) {
    is Requester.App -> {
      put("kind", "app")
      put("pkg", id.pkg)
      put("certSha256", id.certSha256)
      put("domain", reportedDomain)
    }
    is Requester.Web -> {
      put("kind", "web")
      put("https", site.https)
      put("host", site.host)
    }
  }
}

internal fun JsonObject.requester(): Requester = when (string("kind")) {
  "app" -> Requester.App(AppId(string("pkg"), string("certSha256")), optString("domain"))
  "web" -> Requester.Web(site())
  else -> throw IllegalArgumentException("malformed field kind")
}
