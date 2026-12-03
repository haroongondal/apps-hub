package expo.modules.netlenscore

import android.content.Context
import java.net.Inet4Address
import java.net.InetAddress
import org.json.JSONArray
import org.json.JSONObject

// One process-wide lock: the module, both workers, the "This is mine" receiver and the share provider read and write it.
object HomeWatchStore {
  private const val PREFS = "homenet_home_watch"
  private const val KEY = "state"
  private const val HEARTBEAT = "heartbeatAt"
  private const val LAST_CHECK = "lastCheckAt"
  private const val LAST_PING = "lastPingAt"
  private const val HOME_NOW = "homeNow"
  private const val MAX_PEOPLE = 16
  private const val MAX_IPS_PER_PERSON = 4
  private const val MAX_KNOWN = 512
  private val lock = Any()

  fun load(context: Context): HomeWatchState = synchronized(lock) {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
    runCatching { raw?.let { fromJson(JSONObject(it)) } }.getOrNull() ?: HomeWatchState()
  }

  fun update(context: Context, change: (HomeWatchState) -> HomeWatchState): HomeWatchState = synchronized(lock) {
    val next = change(load(context))
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, toJson(next).toString()).commit()
    next
  }

  private fun stamps(context: Context): CheckClock.Stamps {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return CheckClock.Stamps(prefs.getLong(HEARTBEAT, 0L), prefs.getLong(LAST_CHECK, 0L))
  }

  private fun writeStamps(context: Context, s: CheckClock.Stamps) =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(HEARTBEAT, s.heartbeatAt).putLong(LAST_CHECK, s.lastCheckAt).commit()

  /** The health row's last_seen_at, written when the app opens. It never moves lastCheckAt. */
  fun heartbeat(context: Context, now: Long = System.currentTimeMillis()) = synchronized(lock) {
    writeStamps(context, CheckClock.appOpened(stamps(context), now))
  }

  /** A background worker ran: moves the heartbeat and lastCheckAt. Called only from the workers in HomeWatchWork.kt. */
  fun checkRan(context: Context, now: Long = System.currentTimeMillis()) = synchronized(lock) {
    writeStamps(context, CheckClock.workerRan(stamps(context), now))
  }

  fun lastSeenAt(context: Context): Long? = synchronized(lock) {
    stamps(context).heartbeatAt.takeIf { it > 0L }
  }

  /** When a background worker last ran (any network), for the "Last check ran" line; null before the first run. */
  fun lastCheckAt(context: Context): Long? = synchronized(lock) { CheckClock.lastCheck(stamps(context)) }

  /** True when a CHANGED ping is due (ChangedPing.due), and records it as sent. */
  fun claimPing(context: Context, newDevice: Boolean, presenceChanged: Boolean, now: Long = System.currentTimeMillis()): Boolean =
    synchronized(lock) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val due = ChangedPing.due(load(context).settings, newDevice, presenceChanged, prefs.getLong(LAST_PING, 0L), now)
      if (due) prefs.edit().putLong(LAST_PING, now).commit()
      due
    }

  /** The last home_now check (HomeNow), or null. Read by the provider: no network I/O there. */
  fun homeNowCheck(context: Context): HomeNow.Check? = synchronized(lock) {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(HOME_NOW, null) ?: return@synchronized null
    runCatching {
      val o = JSONObject(raw)
      HomeNow.Check(o.getString("homeId"), o.getBoolean("onHome"), o.getLong("handle"), o.getLong("checkedAt"), o.getLong("since"))
    }.getOrNull()
  }

  /** Records one home check, only while the share is served and the checked home is still the saved one. */
  fun recordHomeNow(context: Context, homeId: String, networkHandle: Long?, now: Long = System.currentTimeMillis()) = synchronized(lock) {
    val s = load(context).settings
    if (!HomeNow.served(s.share, s.homeNow) || s.home?.networkId != homeId) return@synchronized
    val c = HomeNow.record(homeNowCheck(context), homeId, networkHandle, now)
    val json = JSONObject().put("homeId", c.homeId).put("onHome", c.onHome).put("handle", c.networkHandle)
      .put("checkedAt", c.checkedAt).put("since", c.since)
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(HOME_NOW, json.toString()).commit()
  }

  /** Forgets the last check: the switches went off or the home changed. */
  fun clearHomeNow(context: Context) = synchronized(lock) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(HOME_NOW).commit()
  }

  /** Applies settings and a device-list snapshot sent by the app; values from JS are checked, not trusted. */
  fun applyFromApp(prev: HomeWatchState, settings: Map<String, Any?>, snapshot: Map<String, Any?>?): HomeWatchState {
    val home = (settings["home"] as? Map<*, *>)?.let { h ->
      val id = h["networkId"] as? String
      val gw = (h["gatewayIp"] as? String)?.takeIf(::isPrivateIpv4)
      val routerId = h["routerId"] as? String
      val routerUrl = (h["routerUrl"] as? String)?.trim()
      // No router ID, or a description URL off the gateway: no home, so nothing runs (fail closed).
      if (id.isNullOrBlank() || gw == null || !HomeRouter.validId(routerId) || routerUrl == null || HomeRouter.target(routerUrl, gw) == null) null
      else HomeNetwork(id, gw, cap((h["label"] as? String).orEmpty()), routerId!!, routerUrl)
    }
    val hours = (settings["newDeviceHours"] as? Number)?.toInt()
    val nextSettings = HomeSettings(
      whoIsHome = settings["whoIsHome"] == true,
      newDevices = settings["newDevices"] == true,
      newDeviceHours = hours?.takeIf { it in HomeSettings.NEW_DEVICE_HOURS } ?: HomeSettings.DEFAULT_NEW_DEVICE_HOURS,
      share = settings["share"] == true,
      homeNow = settings["homeNow"] == true,
      home = home,
    )
    val homeChanged = nextSettings.home?.networkId != prev.settings.home?.networkId
    val base = if (homeChanged) HomeWatchState(settings = nextSettings) else prev.copy(settings = nextSettings)
    if (snapshot == null || nextSettings.home == null) return base
    val byLabel = base.people.associateBy { it.label.lowercase() }
    val people = maps(snapshot["people"]).mapNotNull { p ->
      val label = (p["label"] as? String)?.trim()?.let(::cap)?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
      val ips = (p["ips"] as? List<*>).orEmpty().filterIsInstance<String>().filter(::isPrivateIpv4).distinct().take(MAX_IPS_PER_PERSON)
      val lastSeenAt = (p["lastSeenAt"] as? Number)?.toLong() ?: 0L
      PersonWatch(label, ips, Presence.merge(byLabel[label.lowercase()]?.state, p["seenNow"] == true, lastSeenAt))
    }.distinctBy { it.label.lowercase() }.take(MAX_PEOPLE)
    // A background check may have seen a saved device since the app last did (NewDevices.refreshKnown): keep the later time,
    // or a device the app has not seen for 30 days would be reported as new the next time it answers.
    val checked = base.known.associate { it.ip to it.lastSeenAt }
    val known = maps(snapshot["known"]).mapNotNull { k ->
      val ip = (k["ip"] as? String)?.takeIf(::isPrivateIpv4) ?: return@mapNotNull null
      val lastSeenAt = maxOf((k["lastSeenAt"] as? Number)?.toLong() ?: 0L, checked[ip] ?: 0L)
      NewDevices.Known(ip, lastSeenAt, k["tagged"] == true)
    }.distinctBy { it.ip }.take(MAX_KNOWN)
    return base.copy(people = people, known = known)
  }

  /**
   * The post-scan refresh from the app: the stored switches stay exactly as they are, and a home other than the
   * stored one (or no stored home, or both checks off) changes nothing. Only the label, the description URL and
   * the device snapshot move.
   */
  fun applyHomeSync(prev: HomeWatchState, home: Map<String, Any?>, snapshot: Map<String, Any?>): HomeWatchState {
    val stored = prev.settings
    val storedHome = stored.home
    if (storedHome == null || !stored.pinsHome) return prev
    if (home["networkId"] != storedHome.networkId || home["routerId"] != storedHome.routerId) return prev
    val keepSwitches = mapOf<String, Any?>(
      "whoIsHome" to stored.whoIsHome,
      "newDevices" to stored.newDevices,
      "newDeviceHours" to stored.newDeviceHours,
      "share" to stored.share,
      "homeNow" to stored.homeNow,
      "home" to home,
    )
    val next = applyFromApp(prev, keepSwitches, snapshot)
    return if (next.settings.home?.networkId == storedHome.networkId) next else prev
  }

  fun status(state: HomeWatchState, lastCheckAt: Long? = null): Map<String, Any?> = mapOf(
    "supported" to true,
    "lastCheckAt" to lastCheckAt,
    "settings" to mapOf(
      "whoIsHome" to state.settings.whoIsHome,
      "newDevices" to state.settings.newDevices,
      "newDeviceHours" to state.settings.newDeviceHours,
      "share" to state.settings.share,
      "homeNow" to state.settings.homeNow,
      "home" to state.settings.home?.let {
        mapOf("networkId" to it.networkId, "gatewayIp" to it.gatewayIp, "label" to it.label, "routerId" to it.routerId, "routerUrl" to it.routerUrl)
      },
    ),
    "people" to state.people.map { mapOf("label" to it.label, "present" to it.state.present, "lastSeenAt" to it.state.lastSeenAt) },
    "newDevices" to state.alerts.map {
      mapOf("ip" to it.ip, "firstSeenAt" to it.firstSeenAt, "label" to it.label, "acknowledged" to it.acknowledged, "acknowledgedAt" to it.acknowledgedAt)
    },
  )

  fun isPrivateIpv4(ip: String): Boolean {
    if (!Regex("""^\d{1,3}(\.\d{1,3}){3}$""").matches(ip)) return false
    val addr = runCatching { InetAddress.getByName(ip) }.getOrNull() as? Inet4Address ?: return false
    return addr.isSiteLocalAddress || addr.isLinkLocalAddress
  }

  /** At most 64 UTF-16 units, never ending on half an emoji (the label goes to the share). */
  private fun cap(s: String): String {
    if (s.length <= 64) return s
    return s.take(if (s[63].isHighSurrogate()) 63 else 64)
  }

  private fun maps(v: Any?): List<Map<*, *>> = (v as? List<*>).orEmpty().filterIsInstance<Map<*, *>>()

  private fun toJson(s: HomeWatchState): JSONObject = JSONObject()
    .put("settings", JSONObject()
      .put("whoIsHome", s.settings.whoIsHome)
      .put("newDevices", s.settings.newDevices)
      .put("newDeviceHours", s.settings.newDeviceHours)
      .put("share", s.settings.share)
      .put("homeNow", s.settings.homeNow)
      .put("home", s.settings.home?.let {
        JSONObject().put("networkId", it.networkId).put("gatewayIp", it.gatewayIp).put("label", it.label)
          .put("routerId", it.routerId).put("routerUrl", it.routerUrl)
      } ?: JSONObject.NULL))
    .put("people", JSONArray(s.people.map {
      JSONObject().put("label", it.label).put("ips", JSONArray(it.ips))
        .put("present", it.state.present).put("misses", it.state.misses).put("lastSeenAt", it.state.lastSeenAt)
    }))
    .put("known", JSONArray(s.known.map { JSONObject().put("ip", it.ip).put("lastSeenAt", it.lastSeenAt).put("tagged", it.tagged) }))
    .put("alerts", JSONArray(s.alerts.map {
      JSONObject().put("ip", it.ip).put("firstSeenAt", it.firstSeenAt).put("label", it.label).put("acknowledged", it.acknowledged)
        .put("acknowledgedAt", it.acknowledgedAt ?: JSONObject.NULL)
    }))

  private fun objects(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }

  private fun fromJson(o: JSONObject): HomeWatchState {
    val s = o.optJSONObject("settings") ?: JSONObject()
    val h = s.optJSONObject("home")
    return HomeWatchState(
      settings = HomeSettings(
        whoIsHome = s.optBoolean("whoIsHome"),
        newDevices = s.optBoolean("newDevices"),
        newDeviceHours = s.optInt("newDeviceHours", HomeSettings.DEFAULT_NEW_DEVICE_HOURS),
        share = s.optBoolean("share"),
        homeNow = s.optBoolean("homeNow"),
        home = h?.let {
          HomeNetwork(it.optString("networkId"), it.optString("gatewayIp"), it.optString("label"), it.optString("routerId"), it.optString("routerUrl"))
        },
      ),
      people = objects(o.optJSONArray("people")).map { p ->
        val ips = p.optJSONArray("ips")
        PersonWatch(
          p.optString("label"),
          if (ips == null) emptyList() else (0 until ips.length()).map { ips.optString(it) },
          Presence.State(p.optBoolean("present"), p.optInt("misses"), p.optLong("lastSeenAt")),
        )
      },
      known = objects(o.optJSONArray("known")).map { NewDevices.Known(it.optString("ip"), it.optLong("lastSeenAt"), it.optBoolean("tagged")) },
      alerts = objects(o.optJSONArray("alerts")).map {
        // Older state has no acknowledgedAt: it loads as null, so such a mark counts from the report as before.
        NewDevices.Alert(
          it.optString("ip"), it.optLong("firstSeenAt"), it.optString("label"), it.optBoolean("acknowledged"),
          if (it.isNull("acknowledgedAt")) null else it.optLong("acknowledgedAt"),
        )
      },
    )
  }
}
