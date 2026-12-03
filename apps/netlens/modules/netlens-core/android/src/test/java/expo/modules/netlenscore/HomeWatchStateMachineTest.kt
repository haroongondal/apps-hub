package expo.modules.netlenscore

import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of "Tell me who is home" and "Tell me when a new device joins": the real HomeChecks (which network is
 * home, what is probed, what a check's answer does), HomeWatchStore.applyFromApp and applyHomeSync (the app's syncs),
 * NewDevices.acknowledge ("This is mine"), ChangedPing.due and HomeShareRows, over a phone that moves between its home Wi-Fi,
 * a café whose router has the same address, a router with no ID, an office, mobile data and a VPN, with people's phones and
 * other devices coming and going, the owner flipping switches, tagging, saving devices and opening the app, checks racing
 * those changes, and the clock jumping forward and back.
 *
 * After every step: the router's description is fetched only from a Wi-Fi (not VPN) network whose gateway is the saved
 * home gateway, and nothing is probed unless that network's router answered with the pinned ID and the matching switch is
 * on, and then only addresses on the home /24; a person turns away only in a who-is-home check, after at least 3 missed
 * checks in a row, and turns present only when their phone answered or the app saw it; a new device is never this phone,
 * the router, a saved device seen (by the app or by a check) in the last 30 days, a tagged one, or one reported or marked
 * "This is mine" in the last 30 days; the shares hold nothing while their switch or sharing is off and never an address;
 * a presence ping comes at most once a minute.
 */
class HomeWatchStateMachineTest {
  private val gw = "192.168.1.1"
  private val homeUdn = "uuid:home-router-1"
  private val homeUrl = "http://192.168.1.1:5000/rootDesc.xml"
  private val ipv4 = Regex("""\b\d{1,3}(\.\d{1,3}){3}\b""")
  private val day = 86_400_000L

  private data class Net(val id: String, val wifi: Boolean, val vpn: Boolean, val gateway: String?, val localIp: String?, val udn: String?)

  private val nets = listOf(
    Net("home", true, false, gw, "192.168.1.50", homeUdn),
    Net("homevpn", true, true, gw, "192.168.1.50", homeUdn),
    Net("cafe", true, false, gw, "192.168.1.77", "uuid:cafe-router"),
    Net("noid", true, false, gw, "192.168.1.60", null),
    Net("office", true, false, "10.0.0.1", "10.0.0.5", "uuid:office"),
    Net("mobile", false, false, gw, "192.168.1.9", homeUdn),
  )

  private class Saved(var appSeen: Long, var tagged: Boolean)

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(24).joinToString("\n  "))

    var now = 1_800_000_000_000L
    var state = HomeWatchState()
    var attached = listOf(nets[0])
    // Who answers where. The café reuses the home's addresses.
    val hosts = HashMap<String, HashMap<String, Int>>().apply { for (n in nets) put(n.id, HashMap()) }
    hosts["home"]!![gw] = 80
    hosts["cafe"]!![gw] = 80
    val labels = listOf("Ali", "Sara", "Bilal")
    val phone = HashMap<String, String>() // label -> its phone's address on the home Wi-Fi
    val saved = HashMap<String, Saved>() // the app's saved devices by address
    val workerSeen = HashMap<String, Long>() // when a new-device check last saw a saved device
    var sw = mapOf("whoIsHome" to false, "newDevices" to false, "share" to false, "homeNow" to false)
    var homeMap: Map<String, Any?>? = null
    val misses = HashMap<String, Int>() // who-is-home checks in a row a person's phone did not answer
    var lastPresencePing: Long? = null
    var lastPing = 0L

    fun homeIp(n: Int) = "192.168.1.$n"
    fun snapshot(seenBy: Set<String>): Map<String, Any?> = mapOf(
      "people" to phone.entries.map { (label, ip) ->
        mapOf("label" to label, "ips" to listOf(ip), "lastSeenAt" to (saved[ip]?.appSeen ?: 0L), "seenNow" to (ip in seenBy))
      },
      "known" to saved.entries.map { (ip, s) -> mapOf("ip" to ip, "lastSeenAt" to s.appSeen, "tagged" to s.tagged) },
    )
    fun onHome() = attached.any { it.id == "home" }
    fun appOpens(): Map<String, Any?> {
      // The app's own scan sees the home Wi-Fi only while the phone is on it, and may miss a device.
      val seen = if (onHome()) hosts["home"]!!.keys.filter { r.nextInt(3) != 0 }.toSet() else emptySet()
      for (ip in seen) saved[ip]?.appSeen = now
      return snapshot(seen)
    }
    fun sync(settings: Map<String, Any?>, snap: Map<String, Any?>?) {
      val before = state
      state = HomeWatchStore.applyFromApp(state, settings, snap)
      if (before.settings.home?.networkId != state.settings.home?.networkId) workerSeen.clear()
      val seen = (snap?.get("people") as? List<*>).orEmpty().filterIsInstance<Map<*, *>>().filter { it["seenNow"] == true }.map { (it["label"] as String).lowercase() }.toSet()
      for (p in state.people) {
        val was = before.people.firstOrNull { it.label.equals(p.label, true) }?.state?.present ?: false
        if (!was && p.state.present && p.label.lowercase() !in seen) fail("${p.label} turned present without being seen")
        if (was && !p.state.present && before.settings.home?.networkId == state.settings.home?.networkId) fail("${p.label} turned away in a sync")
      }
    }
    fun settingsMap(): Map<String, Any?> = sw + mapOf("home" to homeMap, "newDeviceHours" to 6)

    // HomeWatch.homeLan with the test's networks: records each description fetch.
    fun pickLan(): HomeChecks.Lan<Net>? {
      val home = state.settings.home ?: return null
      val cands = attached.map { HomeChecks.Candidate(it, it.wifi, it.vpn, it.gateway, it.localIp) }
      return HomeChecks.homeLan(home, cands) { c, target ->
        val n = c.network
        if (!n.wifi || n.vpn || n.gateway != home.gatewayIp) fail("fetched the router description on ${n.id}")
        if (target.ip != home.gatewayIp) fail("fetched the description from ${target.ip}")
        n.udn?.let { "<root><device><UDN>$it</UDN></device></root>" }
      }
    }
    fun sweep(lan: HomeChecks.Lan<Net>, ips: List<String>, why: String): Map<String, Int> {
      val home = state.settings.home ?: fail("swept with no home")
      if (lan.network.udn == null || !lan.network.udn.equals(home.routerId, true) || lan.network.gateway != home.gatewayIp || !lan.network.wifi || lan.network.vpn) {
        fail("$why probed ${lan.network.id}, which is not the saved home")
      }
      if (ips.size > 254) fail("$why probed ${ips.size} addresses")
      for (ip in ips) if (!HomeSubnet.sameSlash24(ip, lan.localIp)) fail("$why probed $ip off the home /24")
      val on = hosts[lan.network.id]!!
      return ips.filter { it in on }.associateWith { on[it]!! }
    }
    fun pingIfDue(newDevice: Boolean, presence: Boolean) {
      if (!ChangedPing.due(state.settings, newDevice, presence, lastPing, now)) return
      if (!newDevice) {
        lastPresencePing?.let { if (now >= it && now - it < ChangedPing.MIN_GAP_MS) fail("two presence pings within a minute") }
        lastPresencePing = now
      }
      if (!state.settings.share) fail("pinged with sharing off")
      lastPing = now
    }

    fun ownerAction() {
      when (r.nextInt(12)) {
        0, 1 -> {
          val k = listOf("whoIsHome", "newDevices", "share", "homeNow")[r.nextInt(4)]
          sw = sw + (k to !(sw[k] as Boolean))
          trace += "switch $k ${sw[k]}"
          sync(settingsMap(), if (r.nextBoolean()) appOpens() else null)
        }
        2 -> { // save the Wi-Fi the phone is on as home: only a router with an ID can be saved (the café is only a lookalike)
          val n = attached.firstOrNull { it.wifi && !it.vpn && (it.id == "home" || it.id == "noid") } ?: return
          homeMap = if (n.udn == null) mapOf("networkId" to "net_${n.id}", "gatewayIp" to n.gateway, "label" to n.id, "routerId" to null, "routerUrl" to homeUrl)
          else mapOf("networkId" to "net_${n.id}", "gatewayIp" to n.gateway, "label" to n.id, "routerId" to n.udn, "routerUrl" to homeUrl)
          trace += "home saved on ${n.id}"
          sync(settingsMap(), appOpens())
        }
        3 -> { // tag a person to a phone on the home Wi-Fi, now and then at an address from another network
          val label = labels[r.nextInt(labels.size)]
          val ip = if (r.nextInt(6) == 0) "10.0.0.${100 + r.nextInt(20)}" else homeIp(100 + r.nextInt(20))
          phone[label] = ip
          saved.getOrPut(ip) { Saved(0L, true) }.tagged = true
          trace += "$label tagged at $ip"
          sync(settingsMap(), appOpens())
        }
        4 -> { // save a device the app sees
          val ip = hosts["home"]!!.keys.filter { it != gw }.randomOrNull(r) ?: return
          if (onHome()) { saved.getOrPut(ip) { Saved(now, false) }; trace += "saved $ip" }
          sync(settingsMap(), appOpens())
        }
        5 -> { // the post-scan refresh (syncHome) or a plain app open
          trace += "app opened"
          val snap = appOpens()
          if (r.nextBoolean() && homeMap != null) sync(settingsMap(), snap)
          else { homeMap?.let { val before = state; state = HomeWatchStore.applyHomeSync(state, it, snap); if (before.settings != state.settings) fail("syncHome changed the switches") } }
        }
        6 -> state.alerts.randomOrNull(r)?.let { a -> trace += "this is mine ${a.ip}"; state = state.copy(alerts = NewDevices.acknowledge(state.alerts, a.ip, now)) }
        7 -> { val p = phone.keys.randomOrNull(r) ?: return; phone.remove(p); trace += "untagged $p"; sync(settingsMap(), null) }
        else -> { // the phone moves
          attached = nets.shuffled(r).take(1 + r.nextInt(3))
          trace += "on ${attached.map { it.id }}"
        }
      }
    }

    fun whoIsHomeCheck() {
      val loaded = state
      val home = loaded.settings.home ?: return
      if (!loaded.settings.whoIsHome) return
      val lan = pickLan() ?: return
      val targets = HomeChecks.whoIsHomeTargets(loaded.people, lan.localIp)
      val alive = sweep(lan, targets, "who-is-home")
      if (r.nextInt(3) == 0) ownerAction() // the owner acts while the check runs
      val before = state
      state = HomeChecks.afterWhoIsHome(state, home.networkId, alive.keys, now)
      trace += "who-is-home check: ${alive.keys}"
      for (p in state.people) {
        val k = p.label.lowercase()
        val answered = p.ips.any { it in alive }
        val prev = before.people.firstOrNull { it.label.equals(p.label, true) }?.state
        if (state.settings.home?.networkId == home.networkId) misses[k] = if (answered) 0 else (misses[k] ?: 0) + 1
        if (prev != null && prev.present && !p.state.present && (misses[k] ?: 0) < Presence.AWAY_AFTER_MISSES) fail("${p.label} turned away after ${misses[k]} missed checks")
        if (prev != null && !prev.present && p.state.present && !answered) fail("${p.label} turned present without answering")
      }
      pingIfDue(newDevice = false, presence = ChangedPing.presenceChanged(before.people, state.people))
    }

    fun newDeviceCheck() {
      val loaded = state
      val home = loaded.settings.home ?: return
      if (!loaded.settings.newDevices) return
      val lan = pickLan() ?: return
      val alive = sweep(lan, HomeSubnet.sweepHosts(lan.localIp), "new-device")
      if (r.nextInt(3) == 0) ownerAction()
      val ordered = HomeSubnet.sweepHosts(lan.localIp).filter { it in alive }.map { NewDevices.Alive(it, alive[it]) }
      val before = state
      val (next, fresh) = HomeChecks.afterNewDevices(state, home, lan.localIp, ordered, alive.keys, now)
      state = next
      if (fresh.isNotEmpty() && !state.settings.newDevices) fail("reported a new device after the switch went off")
      val since = now - NewDevices.WINDOW_DAYS * day
      for (a in fresh) {
        trace += "new device ${a.ip} (${a.label})"
        if (a.ip == lan.localIp) fail("this phone reported as new")
        if (a.ip == home.gatewayIp) fail("the router reported as new")
        if (a.ip !in alive) fail("${a.ip} reported but did not answer")
        val s = saved[a.ip]
        val inSync = before.known.any { it.ip == a.ip }
        if (inSync && s != null && s.tagged) fail("a tagged device reported as new")
        val seenAt = maxOf(s?.appSeen ?: Long.MIN_VALUE, workerSeen[a.ip] ?: Long.MIN_VALUE)
        if (inSync && seenAt >= since) fail("${a.ip}, a saved device last seen ${(now - seenAt) / day} days ago, reported as new")
        before.alerts.firstOrNull { it.ip == a.ip }?.let { old ->
          if (maxOf(old.firstSeenAt, old.acknowledgedAt ?: 0L) >= since) fail("${a.ip} reported again within 30 days")
        }
        if (a.label !in setOf("iPhone or iPad", "Computer", "Unknown device")) fail("a guess that is not one of the three: ${a.label}")
      }
      for (ip in alive.keys) if (before.known.any { it.ip == ip }) workerSeen[ip] = maxOf(workerSeen[ip] ?: 0L, now)
      if (fresh.isNotEmpty()) pingIfDue(newDevice = true, presence = false)
    }

    fun shares() {
      val who = HomeShareRows.whoIsHome(state)
      val devices = HomeShareRows.newDevices(state)
      if ((!state.settings.share || !state.settings.whoIsHome) && who.isNotEmpty()) fail("who_is_home served with its switch off")
      if ((!state.settings.share || !state.settings.newDevices) && devices.isNotEmpty()) fail("new_devices served with its switch off")
      for (row in who + devices) for (v in row) if (v is String && ipv4.containsMatchIn(v)) fail("a share row holds an address: $v")
    }

    repeat(220) {
      when (r.nextInt(15)) {
        in 0..3 -> ownerAction()
        4, 5 -> { // people and devices come and go
          val ip = if (r.nextBoolean() && phone.isNotEmpty()) phone.values.random(r) else homeIp(100 + r.nextInt(40))
          val net = if (r.nextInt(4) == 0) "cafe" else "home"
          if (hosts[net]!!.remove(ip) == null) hosts[net]!![ip] = listOf(62078, 445, 80, 22)[r.nextInt(4)]
        }
        6, 7 -> whoIsHomeCheck()
        8 -> { // a phone arrives or leaves and two checks run close together
          phone.values.randomOrNull(r)?.let { ip -> if (hosts["home"]!!.remove(ip) == null) hosts["home"]!![ip] = 62078 }
          whoIsHomeCheck()
          now += 20_000L
          whoIsHomeCheck()
        }
        9, 10 -> newDeviceCheck()
        11 -> now += listOf(15 * 60_000L, 30_000L, 6 * 3_600_000L)[r.nextInt(3)]
        12, 13 -> now += listOf(3 * day, 12 * day, 20 * day, 31 * day)[r.nextInt(4)]
        else -> if (r.nextInt(4) == 0) { now -= listOf(day, 60_000L)[r.nextInt(2)]; trace += "clock set back" } else now += 15 * 60_000L
      }
      // This phone is on the home Wi-Fi at its own address while it is there.
      if (onHome()) hosts["home"]!!["192.168.1.50"] = 443 else hosts["home"]!!.remove("192.168.1.50")
      shares()
    }
  }

  @Test fun checksRunOnlyOnTheHomeWifiAndReportOnlyWhatTheRulesAllow() {
    for (seed in 1..600) play(seed)
  }
}
