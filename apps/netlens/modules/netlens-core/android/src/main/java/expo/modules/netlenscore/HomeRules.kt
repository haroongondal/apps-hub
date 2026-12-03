package expo.modules.netlenscore

import android.content.ActivityNotFoundException
import expo.modules.netlenscore.applink.AppLinkGuard

// Pure twins of packages/core presence.ts and new-devices.ts; HomeRulesTest runs the same fixtures.

object Presence {
  const val AWAY_AFTER_MISSES = 3

  data class State(val present: Boolean, val misses: Int, val lastSeenAt: Long)

  val UNKNOWN = State(present = false, misses = AWAY_AFTER_MISSES, lastSeenAt = 0L)

  fun next(prev: State, answered: Boolean, now: Long, awayAfter: Int = AWAY_AFTER_MISSES): State {
    if (answered) return State(present = true, misses = 0, lastSeenAt = maxOf(prev.lastSeenAt, now))
    val misses = prev.misses + 1
    return State(present = prev.present && misses < awayAfter, misses = misses, lastSeenAt = prev.lastSeenAt)
  }

  fun merge(prev: State?, seenNow: Boolean, lastSeenAt: Long): State {
    val base = prev ?: UNKNOWN.copy(lastSeenAt = lastSeenAt)
    return if (seenNow && (prev == null || lastSeenAt > prev.lastSeenAt)) next(base, true, lastSeenAt) else base
  }
}

object NewDevices {
  const val WINDOW_DAYS = 30
  const val MAX_ALERTS = 200
  private const val DAY_MS = 86_400_000L

  data class Alive(val ip: String, val port: Int?)
  data class Known(val ip: String, val lastSeenAt: Long, val tagged: Boolean)
  /** [acknowledgedAt] is when the owner tapped "This is mine"; null when never (or before it was kept). */
  data class Alert(val ip: String, val firstSeenAt: Long, val label: String, val acknowledged: Boolean, val acknowledgedAt: Long? = null)

  fun find(
    alive: List<Alive>,
    known: List<Known>,
    alerts: List<Alert>,
    selfIp: String,
    gatewayIp: String?,
    now: Long,
    windowDays: Int = WINDOW_DAYS,
  ): List<Alive> {
    val since = now - windowDays * DAY_MS
    val skip = mutableSetOf(selfIp)
    if (gatewayIp != null) skip += gatewayIp
    known.filter { it.tagged || it.lastSeenAt >= since }.mapTo(skip) { it.ip }
    // A report, or "This is mine", holds for 30 days from the later of the two: an address alone cannot say it is still the same device.
    alerts.filter { maxOf(it.firstSeenAt, it.acknowledgedAt ?: 0L) >= since }.mapTo(skip) { it.ip }
    return alive.filter { skip.add(it.ip) }
  }

  fun guess(port: Int?): String = when (port) {
    62078 -> "iPhone or iPad"
    445 -> "Computer"
    else -> "Unknown device"
  }

  fun record(alerts: List<Alert>, fresh: List<Alert>, now: Long, windowDays: Int = WINDOW_DAYS): List<Alert> {
    val since = now - windowDays * DAY_MS
    val freshIps = fresh.map { it.ip }.toSet()
    val kept = alerts.filter { (it.acknowledged || it.firstSeenAt >= since) && it.ip !in freshIps }
    return (fresh + kept).sortedByDescending { it.firstSeenAt }.take(MAX_ALERTS)
  }

  fun acknowledge(alerts: List<Alert>, ip: String, now: Long): List<Alert> =
    alerts.map { if (it.ip == ip) it.copy(acknowledged = true, acknowledgedAt = now) else it }

  fun refreshKnown(known: List<Known>, aliveIps: Set<String>, now: Long): List<Known> =
    known.map { if (it.ip in aliveIps) it.copy(lastSeenAt = maxOf(it.lastSeenAt, now)) else it }
}

/**
 * New-device notification words: the same generic words on and off the lock screen. No address, guess, device name or Wi-Fi
 * name: Android shows a private notification's full content on a secure lock screen unless the owner turned off "Show
 * sensitive content" (on by default). The details are in the app's device list.
 */
object NewDeviceNotice {
  const val TITLE = "New device on your home Wi-Fi"
  const val TEXT = "Tap to see your devices."
}

object HomeSubnet {
  private fun octets(ip: String): List<Int>? =
    ip.trim().split('.').takeIf { it.size == 4 }?.map { it.toIntOrNull() ?: return null }?.takeIf { o -> o.all { it in 0..255 } }

  fun sameSlash24(a: String, b: String): Boolean {
    val x = octets(a) ?: return false
    val y = octets(b) ?: return false
    return x.take(3) == y.take(3)
  }

  // The same /24 window as subnet-calculator.ts (network and broadcast excluded, this phone included).
  fun sweepHosts(localIp: String): List<String> {
    val o = octets(localIp) ?: return emptyList()
    return (1..254).map { "${o[0]}.${o[1]}.${o[2]}.$it" }
  }
}

data class HomeNetwork(
  val networkId: String,
  val gatewayIp: String,
  val label: String,
  val routerId: String = "",
  val routerUrl: String = "",
)

// 192.168.1.1 is on many Wi-Fis: home is the gateway address AND the router's own UPnP ID (first UDN of its description); no ID, no run.
object HomeRouter {
  const val TIMEOUT_MS = 2_000
  const val MAX_BYTES = 262_144
  private val UDN = Regex("""<UDN>\s*(uuid:[^<>\s]{1,128})\s*</UDN>""", RegexOption.IGNORE_CASE)
  private val ID = Regex("""^uuid:[^<>\s]{1,128}$""", RegexOption.IGNORE_CASE)
  private val URL = Regex("""^http://(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?(/[\x21-\x7e]*)?$""", RegexOption.IGNORE_CASE)

  data class Target(val ip: String, val port: Int, val path: String)

  fun routerId(description: String?): String? = description?.let { UDN.find(it)?.groupValues?.get(1) }

  fun validId(id: String?): Boolean = id != null && ID.matches(id)

  fun target(url: String, gatewayIp: String): Target? {
    val m = URL.matchEntire(url.trim()) ?: return null
    val port = m.groupValues[2].ifEmpty { "80" }.toInt()
    if (m.groupValues[1] != gatewayIp || port !in 1..65535) return null
    return Target(gatewayIp, port, m.groupValues[3].ifEmpty { "/" })
  }

  fun request(t: Target): String = "GET ${t.path} HTTP/1.0\r\nHost: ${t.ip}:${t.port}\r\nConnection: close\r\n\r\n"

  fun matches(home: HomeNetwork, gatewayIp: String?, description: String?): Boolean =
    gatewayIp == home.gatewayIp && validId(home.routerId) && routerId(description).equals(home.routerId, ignoreCase = true)
}

data class HomeSettings(
  val whoIsHome: Boolean = false,
  val newDevices: Boolean = false,
  val newDeviceHours: Int = DEFAULT_NEW_DEVICE_HOURS,
  val share: Boolean = false,
  /** "Tell my other apps when I'm on my home Wi-Fi": the home_now share (HomeNow), served only while share is on too. */
  val homeNow: Boolean = false,
  val home: HomeNetwork? = null,
) {
  /** A home stays saved while any switch that checks it is on (twin of pinsHome in packages/core home-watch.ts). */
  val pinsHome: Boolean get() = whoIsHome || newDevices || homeNow

  companion object {
    val NEW_DEVICE_HOURS = listOf(3, 6, 12, 24)
    const val DEFAULT_NEW_DEVICE_HOURS = 6
  }
}

data class PersonWatch(val label: String, val ips: List<String>, val state: Presence.State)

data class HomeWatchState(
  val settings: HomeSettings = HomeSettings(),
  val people: List<PersonWatch> = emptyList(),
  val known: List<NewDevices.Known> = emptyList(),
  val alerts: List<NewDevices.Alert> = emptyList(),
)

object HomeShareRows {
  const val AUTHORITY = "com.haroon.netlens.applink"
  const val WHO_IS_HOME_PATH = "who_is_home"
  const val NEW_DEVICES_PATH = "new_devices"
  val WHO_IS_HOME_COLUMNS = arrayOf("person", "present", "last_seen_at")
  val NEW_DEVICES_COLUMNS = arrayOf("first_seen_at", "label", "acknowledged")
  const val WHO_IS_HOME_LIMIT = 16
  const val NEW_DEVICES_LIMIT = 200
  // appHealthShare('netlens') in packages/app-link-contract; not personal, so served whether sharing is on or not.
  const val HEALTH_PATH = "health"
  val HEALTH_COLUMNS = arrayOf("app_id", "accessibility", "listener", "ai_source", "last_seen_at")
  const val HEALTH_LIMIT = 1

  /** HomeNet has no accessibility service, no notification listener and no AI. */
  fun health(lastSeenAt: Long?): List<Array<Any?>> = listOf(arrayOf("netlens", null, null, "none", lastSeenAt))

  fun whoIsHome(state: HomeWatchState): List<Array<Any>> =
    if (!state.settings.share || !state.settings.whoIsHome) emptyList()
    else state.people.take(WHO_IS_HOME_LIMIT).map { arrayOf(it.label, if (it.state.present) 1 else 0, it.state.lastSeenAt) }

  fun newDevices(state: HomeWatchState): List<Array<Any>> =
    if (!state.settings.share || !state.settings.newDevices) emptyList()
    else state.alerts.take(NEW_DEVICES_LIMIT).map { arrayOf(it.firstSeenAt, it.label, if (it.acknowledged) 1 else 0) }
}

/** The data-free CHANGED ping to Halo (CHANGED_PING in app-link-contract): when it is due. */
object ChangedPing {
  const val ACTION = "com.haroon.autopilot.CHANGED"
  const val TARGET_PACKAGE = "com.haroon.halo"
  const val MIN_GAP_MS = 60_000L

  /** Sends only to a verified Halo, and only then spends the rate-limit claim, so a refused ping never delays a real one. */
  fun deliver(trusted: () -> Boolean, claim: () -> Boolean, send: () -> Unit): Boolean {
    if (!trusted() || !claim()) return false
    send()
    return true
  }

  fun presenceChanged(before: List<PersonWatch>, after: List<PersonWatch>): Boolean {
    fun home(people: List<PersonWatch>) = people.filter { it.state.present }.map { it.label.lowercase() }.toSet()
    return home(before) != home(after)
  }

  /** A new device always pings; a presence change at most once a minute. Nothing pings while sharing is off. */
  fun due(settings: HomeSettings, newDevice: Boolean, presenceChanged: Boolean, lastPingAt: Long, now: Long): Boolean {
    if (!settings.share) return false
    if (newDevice && settings.newDevices) return true
    // A clock set back counts as due, so the ping never stalls until the clock catches up.
    return presenceChanged && settings.whoIsHome && (now - lastPingAt >= MIN_GAP_MS || now < lastPingAt)
  }
}

/** PROPOSE_TASK to Deputy (app-link-contract links.ts); DeputyProposalTest binds SPEC to fixtures/propose-task-extras.json. */
object DeputyProposal {
  const val ACTION = "com.haroon.deputy.action.PROPOSE_TASK"
  const val DEPUTY_PACKAGE = "com.haroon.deputy"
  // Lower 16 bits only: FragmentActivity refuses larger request codes.
  const val REQUEST_CODE = 0x4e44
  val SPEC = mapOf(
    "task" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING, max = 300, required = true),
    "context" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING, max = 2000),
    "apps" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.STRING_ARRAY, max = 20),
    "ref" to AppLinkGuard.ExtraSpec(AppLinkGuard.ExtraType.LONG),
  )

  /** Null when started; otherwise the outcome to resolve with. An untrusted or missing Deputy is "not_installed" and nothing is sent. */
  fun start(trusted: () -> Boolean, go: () -> Unit): String? {
    if (!trusted()) return "not_installed"
    return try {
      go()
      null
    } catch (_: ActivityNotFoundException) {
      "not_installed"
    } catch (_: SecurityException) {
      "refused"
    }
  }

  /** Only task and, when not blank, context; the owner picks the apps in Deputy's draft. Null when the extras break the contract. */
  fun extras(task: String, context: String): Map<String, Any>? {
    val raw = if (context.isBlank()) mapOf("task" to task) else mapOf("task" to task, "context" to context)
    return (AppLinkGuard.validateExtras(SPEC, raw) as? AppLinkGuard.ExtrasCheck.Ok)?.extras
  }

  /** Deputy answers with a `code` extra (PROPOSE_TASK_RESULTS); anything else, or no answer, is not a hand-over. */
  fun outcome(resultOk: Boolean, code: String?): String = when {
    resultOk && code == "handed_over" -> "handed_over"
    code == null || code == "cancelled" -> "cancelled"
    else -> "refused"
  }
}

/** The decisions of HomeWatch's background checks without Android: HomeWatchWork.kt does the lookups, the fetch and the sweep. */
object HomeChecks {
  /** One network Android knows of, looked up locally (capabilities and link properties). */
  data class Candidate<N>(val network: N, val wifi: Boolean, val vpn: Boolean, val gateway: String?, val localIp: String?)

  data class Lan<N>(val network: N, val localIp: String)

  /**
   * The first Wi-Fi network (not a VPN) whose default gateway is the saved home gateway AND whose router answers with the
   * pinned ID (HomeRouter); null otherwise. The router's description is fetched only from such a network's gateway.
   */
  inline fun <N> homeLan(home: HomeNetwork, candidates: List<Candidate<N>>, fetch: (Candidate<N>, HomeRouter.Target) -> String?): Lan<N>? {
    val target = HomeRouter.target(home.routerUrl, home.gatewayIp) ?: return null
    for (c in candidates) {
      if (!c.wifi || c.vpn) continue
      val localIp = c.localIp ?: continue
      if (c.gateway != home.gatewayIp) continue
      if (HomeRouter.matches(home, c.gateway, fetch(c, target))) return Lan(c.network, localIp)
    }
    return null
  }

  /** The tagged people's last addresses on the home /24: the only addresses "Tell me who is home" probes. */
  fun whoIsHomeTargets(people: List<PersonWatch>, localIp: String): List<String> =
    people.flatMap { it.ips }.filter { HomeSubnet.sameSlash24(it, localIp) }.distinct()

  /** One who-is-home check's answer, unless the saved home changed while it ran. */
  fun afterWhoIsHome(s: HomeWatchState, homeId: String, alive: Set<String>, now: Long): HomeWatchState =
    if (s.settings.home?.networkId != homeId) s
    else s.copy(people = s.people.map { p -> p.copy(state = Presence.next(p.state, p.ips.any { it in alive }, now)) })

  /** One new-device check's answer and the devices to report, unless the home changed or the switch went off while it ran. */
  fun afterNewDevices(s: HomeWatchState, home: HomeNetwork, localIp: String, ordered: List<NewDevices.Alive>, aliveIps: Set<String>, now: Long): Pair<HomeWatchState, List<NewDevices.Alert>> {
    if (s.settings.home?.networkId != home.networkId || !s.settings.newDevices) return s to emptyList()
    val fresh = NewDevices.find(ordered, s.known, s.alerts, localIp, home.gatewayIp, now)
      .map { NewDevices.Alert(it.ip, now, NewDevices.guess(it.port), acknowledged = false) }
    return s.copy(alerts = NewDevices.record(s.alerts, fresh, now), known = NewDevices.refreshKnown(s.known, aliveIps, now)) to fresh
  }
}
