package expo.modules.opentunnelnative

import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of the kill switch as OpenTunnelVpnService runs it (the service needs Android, so its command handling
 * is mirrored here step for step around the real KillSwitch and ServiceContracts rules), over a model of Android's VPN
 * interfaces: an app has one live interface, the newest establish() replaces the old one (whose descriptor is then dead), a
 * stopped engine closes its own, another VPN app takes the slot with a revoke, and process death closes everything.
 *
 * The OpenVPN engine starts, establishes its tunnel later, connects, reasserts, drops, is refused or times out, and reports
 * through main-thread posts and RELEASE intents that may come late (after a relay switch). The WireGuard engine comes up inside
 * start() (or start() fails), and its tunnel can go down by itself (GoBackend's own VpnService ended) or be taken by another
 * VPN; GoBackend reports DOWN for those and for every stop the service asks for, and the real KillSwitch.onWireGuardDown decides
 * which of them send a RELEASE. A status the engine decided to post
 * reads the service's `engine` only when it reaches TunnelEventBus, which may be after a relay switch or a Disconnect cleared
 * it, and a posted status still runs on the main thread after the service ended (it holds the instance and may write its
 * prefs). Disconnect stops the engine on the stop executor. Each status goes through the real KillSwitch.onEngineStatus, the
 * one decision OpenTunnelVpnService's listener calls (KillSwitchWiringTest pins that). The owner connects with the switch on
 * or off, disconnects, and the app moves to another relay after a drop without stopping first.
 *
 * Whenever the main thread is idle: while the block is armed and no tunnel of the current engine is up, the live interface is
 * the block, which keeps every app but TunnelWall off the network; the switch is armed exactly when a tunnel connected with
 * it on and no Disconnect, revoke or start with it off came since (unless Android refused the block, and then the app is told
 * it is not blocking); with the switch off or lifted no block is left; the armed state saved for the next start says the
 * same once the service has ended; and the app is never told it is blocking while no interface holds the traffic.
 */
class KillSwitchServiceStateMachineTest {
  private sealed class Iface {
    data class Block(val fd: Int) : Iface()
    data class Engine(val session: Long) : Iface()
    object Other : Iface()
  }

  private enum class Phase { STARTING, ESTABLISHED, CONNECTED, REASSERTING, DEAD }

  private class Session(val id: Long, val wireGuard: Boolean) {
    var phase = Phase.STARTING
    var revoked = false
    var wasUp = false
  }

  private sealed class Msg {
    data class Start(val killSwitch: Boolean) : Msg()
    object Stop : Msg()
    data class Release(val session: Long, val revoked: Boolean) : Msg()
    object Implicit : Msg()
    object Revoke : Msg()
    // `from` is the engine the service had when the status reached TunnelEventBus (the listener runs on the poster's thread);
    // `sender` is the engine that really posted it, null for the service's own posts.
    class Status(val state: String, val from: Session?, val sender: Session?) : Msg() {
      override fun toString() = "Status($state from ${from?.id} sent by ${sender?.id})"
    }
  }

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(16).joinToString("\n  "))

    // Android.
    var live: Iface? = null
    var nextFd = 1
    var alwaysOn = r.nextBoolean()
    // Process-wide state.
    var prefsArmed = false
    val queue = ArrayDeque<Msg>()
    var sessions = 0L
    // The service (null while it is not running).
    var running = false
    var armed = false
    var killSwitchEnabled = false
    var blockFd: Int? = null
    var engineStartedSinceBlock = false
    var engine: Session? = null
    var published = false
    var refusedBlock = false
    var sinceConnected = false
    // Statuses an engine decided to post that have not yet read the service's `engine`.
    val pending = ArrayList<Pair<Session, String>>()
    // The stop executor: runs accepted by StopPolicy, each with the start generation it was asked for and the engine it stops.
    val stopRuns = ArrayDeque<Long>()
    var startGeneration = 0L
    var stopRunGeneration: Long? = null
    var wantBlock = false // the rule in words: a tunnel connected with the switch on, and no Disconnect, revoke or start with the switch off since // the app's view: the tunnel was up before this error, so it moves to another relay

    fun land(i: Int) {
      val (s, state) = pending.removeAt(i)
      queue += Msg.Status(state, engine, s)
    }
    // A stopping engine waits for its own thread, so what it had decided to post reaches the bus first, reading `engine` either
    // before the service cleared it or after.
    fun drain(s: Session?, cleared: Boolean) {
      var i = 0
      while (i < pending.size) {
        if (pending[i].first === s) {
          val (_, state) = pending.removeAt(i)
          queue += Msg.Status(state, if (cleared || r.nextBoolean()) null else s, s)
        } else i++
      }
    }
    fun servicePost(state: String) { queue += Msg.Status(state, engine, null) }

    fun establish(owner: Iface): Boolean {
      if (owner is Iface.Block && r.nextInt(40) == 0) return false // Builder.establish() returned null or threw
      live = owner
      return true
    }
    fun closeFd(fd: Int) { if (live == Iface.Block(fd)) live = null }
    fun setArmed(v: Boolean) { armed = v; prefsArmed = v }
    fun publish(v: Boolean) { published = v }

    fun holdBlock(): Boolean {
      if (KillSwitch.reusesBlock(blockFd != null, engineStartedSinceBlock)) return true
      val stale = blockFd
      val fd = nextFd++
      blockFd = if (establish(Iface.Block(fd))) fd else null
      engineStartedSinceBlock = false
      val outcome = KillSwitch.afterEstablish(stale != null, blockFd != null)
      if (outcome.closeOld) stale?.let(::closeFd)
      outcome.publish?.let(::publish)
      refusedBlock = blockFd == null
      return outcome.held
    }
    fun releaseBlock() {
      val held = blockFd ?: return
      blockFd = null
      closeFd(held)
      publish(false)
    }
    // A stop the service asked for. GoBackend answers it with DOWN, which the engine posts while the service has already cleared
    // `engine` (every caller clears it first), and asks onWireGuardDown whether to send a RELEASE.
    fun stopEngine(s: Session?) {
      if (s == null) return
      val wasRunning = s.phase != Phase.DEAD
      if (s.phase != Phase.DEAD) s.phase = Phase.DEAD
      if (live == Iface.Engine(s.id)) live = null
      if (s.wireGuard && wasRunning) {
        queue += Msg.Status(TunnelStatus.DISCONNECTED, null, s)
        KillSwitch.onWireGuardDown(s.wasUp, stopping = true, consentLost = false)?.let { queue += Msg.Release(s.id, it.revoked) }
        s.wasUp = false
      }
    }
    // GoBackend's own VpnService ended without the service asking: the system stopped it, or another VPN took the slot.
    fun wireGuardDown(s: Session, consentLost: Boolean) {
      val wasUp = s.wasUp
      s.phase = Phase.DEAD
      s.wasUp = false
      if (live == Iface.Engine(s.id)) live = null
      trace += "  WireGuard ${s.id} went down by itself${if (consentLost) " (slot taken)" else ""}"
      pending += s to TunnelStatus.DISCONNECTED
      KillSwitch.onWireGuardDown(wasUp, stopping = false, consentLost = consentLost)?.let { queue += Msg.Release(s.id, it.revoked) }
    }
    fun endService() { running = false; releaseBlock(); stopEngine(engine); engine = null }
    fun failStart() {
      engine = null
      servicePost(TunnelStatus.ERROR)
      if (armed && holdBlock()) return
      endService()
    }
    // OpenTunnelVpnService.stopTunnel's executor run: unless a start claimed the tunnel since the stop was asked for, it clears
    // and stops the engine, reports `disconnected` and ends the service.
    fun runStop() {
      val gen = stopRuns.removeFirstOrNull() ?: return
      trace += "  stop run for generation $gen"
      // A start since has stopped this run's engine itself; `engine` is then the new one.
      val active = if (ServiceContracts.stopRunOwnsEngine(startGeneration, gen)) engine.also { engine = null } else null
      drain(active, cleared = false)
      stopEngine(active)
      if (startGeneration == gen) {
        servicePost(TunnelStatus.DISCONNECTED)
        endService()
      }
      if (stopRunGeneration == gen) stopRunGeneration = null
    }
    fun startEngine() {
      if (blockFd != null) engineStartedSinceBlock = true
      if (r.nextInt(8) == 0) { trace += "  config refused"; failStart(); return }
      val s = Session(++sessions, wireGuard = r.nextInt(3) == 0)
      engine = s
      if (!s.wireGuard) return
      // WireGuardEngine.start: GoBackend brings the tunnel up inside setState(UP) and reports UP from this thread, after the
      // service set `engine`; or it stays DOWN and start() throws.
      if (r.nextInt(6) == 0) { trace += "  WireGuard ${s.id} stayed down"; failStart(); return }
      establish(Iface.Engine(s.id))
      s.phase = Phase.CONNECTED
      s.wasUp = true
      trace += "  WireGuard ${s.id} up"
      queue += Msg.Status(TunnelStatus.CONNECTED, s, s)
    }
    fun create() {
      if (running) return
      running = true
      armed = prefsArmed
      killSwitchEnabled = armed
    }

    fun handle(m: Msg) {
      trace += "handle $m"
      when (m) {
        is Msg.Start -> {
          create()
          if (!m.killSwitch) wantBlock = false
          killSwitchEnabled = m.killSwitch
          setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.START))
          if (!armed) releaseBlock()
          startGeneration++
          if (armed) holdBlock()
          val previous = engine
          engine = null
          drain(previous, cleared = false)
          stopEngine(previous)
          servicePost(TunnelStatus.CONNECTING)
          startEngine()
        }
        Msg.Stop -> {
          create()
          wantBlock = false
          setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.USER_STOP))
          releaseBlock()
          if (stopRunGeneration == null || stopRunGeneration != startGeneration) {
            stopRunGeneration = startGeneration
            servicePost(TunnelStatus.DISCONNECTING)
            stopRuns += startGeneration
          }
        }
        is Msg.Release -> {
          create()
          val nextArmed = KillSwitch.onRelease(armed, killSwitchEnabled, engine?.id, m.session, m.revoked) ?: return
          if (m.revoked) wantBlock = false
          val ended = engine
          engine = null
          drain(ended, cleared = true)
          stopEngine(ended)
          setArmed(nextArmed)
          if (armed && holdBlock()) return
          endService()
        }
        Msg.Implicit -> {
          create()
          val engineRunning = engine != null
          if (armed && !engineRunning && holdBlock()) return
          endService()
        }
        Msg.Revoke -> if (running) {
          wantBlock = false
          setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.BLOCK_REVOKED))
          releaseBlock()
          val active = engine
          engine = null
          drain(active, cleared = true)
          stopEngine(active)
          servicePost(TunnelStatus.DISCONNECTED)
          endService()
        }
        // The posted runnable runs even after the service ended: it holds the old instance, whose engine is null.
        is Msg.Status -> {
          if (m.state == TunnelStatus.CONNECTED && running && m.sender != null && m.sender === engine && killSwitchEnabled) wantBlock = true
          KillSwitch.onEngineStatus(armed, killSwitchEnabled, m.from, engine, m.state)?.let {
            setArmed(it.armed)
            if (it.release) releaseBlock()
          }
        }
      }
    }

    fun idleCheck() {
      if (running && armed != wantBlock) fail("armed is $armed, but the switch should be ${if (wantBlock) "armed" else "off"}")
      if (!running && prefsArmed != wantBlock) fail("the saved armed state is $prefsArmed after the service ended, but should be $wantBlock")
      if (!running) {
        if (live is Iface.Block) fail("a block interface outlived the service")
        return
      }
      val e = engine
      val tunnelUp = e != null && (e.phase == Phase.CONNECTED || e.phase == Phase.REASSERTING) && live == Iface.Engine(e.id)
      val engineHolds = e != null && e.phase != Phase.DEAD && live == Iface.Engine(e.id)
      if (armed && !tunnelUp && !engineHolds && live != blockFd?.let { Iface.Block(it) } && !refusedBlock) {
        fail("armed with no tunnel up, and the live interface is $live, not the block $blockFd")
      }
      if (armed && !tunnelUp && !engineHolds && refusedBlock && published) fail("the app is told it is blocking after Android refused the block")
      if (!armed && blockFd != null) fail("the kill switch is not armed but block $blockFd is held")
      if (published && live == null) fail("the app is told it is blocking while no interface holds the traffic")
    }

    // The engine's own life, off the main thread: it posts status and sends RELEASE.
    fun engineStep() {
      val s = engine ?: return
      if (s.wireGuard) {
        if (s.phase == Phase.CONNECTED && r.nextInt(3) == 0) {
          wireGuardDown(s, consentLost = false)
          if (r.nextBoolean()) sinceConnected = true
        }
        return
      }
      val wasUp = s.phase == Phase.CONNECTED || s.phase == Phase.REASSERTING
      when (s.phase) {
        Phase.STARTING -> when (r.nextInt(4)) {
          0 -> { // refused or timed out before its tunnel came up
            s.phase = Phase.DEAD
            pending += s to TunnelStatus.ERROR; queue += Msg.Release(s.id, false)
          }
          else -> { s.phase = Phase.ESTABLISHED; establish(Iface.Engine(s.id)); trace += "  engine ${s.id} tunnel up" }
        }
        Phase.ESTABLISHED -> if (r.nextInt(4) == 0) {
          stopEngine(s)
          pending += s to TunnelStatus.ERROR; queue += Msg.Release(s.id, false)
        } else {
          s.phase = Phase.CONNECTED; pending += s to TunnelStatus.CONNECTED
        }
        Phase.CONNECTED -> when (r.nextInt(3)) {
          0 -> { s.phase = Phase.REASSERTING; pending += s to TunnelStatus.REASSERTING }
          else -> { // dropped: fail() stops the engine, then posts error and RELEASE(hold)
            stopEngine(s)
            trace += "  engine ${s.id} dropped"
            pending += s to TunnelStatus.ERROR; queue += Msg.Release(s.id, false)
            sinceConnected = wasUp
          }
        }
        Phase.REASSERTING -> if (r.nextBoolean()) { s.phase = Phase.CONNECTED; pending += s to TunnelStatus.CONNECTED } else {
          stopEngine(s)
          pending += s to TunnelStatus.ERROR; queue += Msg.Release(s.id, false)
          sinceConnected = true
        }
        Phase.DEAD -> Unit
      }
    }

    repeat(200) {
      when (r.nextInt(16)) {
        0, 1 -> { val on = r.nextInt(4) != 0; trace += "owner connects (switch $on)"; queue += Msg.Start(on) }
        2 -> { trace += "owner disconnects"; queue += Msg.Stop }
        in 3..6 -> engineStep()
        7 -> if (sinceConnected) { // the app moves to the next relay, without a stop, keeping the switch as it was
          sinceConnected = false
          trace += "app fails over"
          queue += Msg.Start(killSwitchEnabled)
        }
        8 -> if (live != null && r.nextInt(3) == 0) { // another VPN app takes the slot
          val was = live
          live = Iface.Other
          trace += "another VPN took the slot from $was"
          when (was) {
            is Iface.Block -> queue += Msg.Revoke
            is Iface.Engine -> engine?.takeIf { it.id == was.session && it.phase != Phase.DEAD }?.let { s ->
              s.revoked = true
              if (s.wireGuard) wireGuardDown(s, consentLost = true) else {
                s.phase = Phase.DEAD
                pending += s to TunnelStatus.DISCONNECTED; queue += Msg.Release(s.id, true)
              }
            }
            else -> Unit
          }
        }
        9 -> if (r.nextInt(4) == 0) { // the process dies: its descriptors close, queued work is lost
          trace += "process died (always-on $alwaysOn)"
          if (live is Iface.Block || live is Iface.Engine) live = null
          queue.clear(); pending.clear(); stopRuns.clear(); stopRunGeneration = null
          running = false; engine = null; blockFd = null; published = false; refusedBlock = false
          armed = false
          if (alwaysOn) queue += Msg.Implicit
        }
        10 -> if (r.nextInt(5) == 0) alwaysOn = !alwaysOn
        11 -> if (pending.isNotEmpty()) land(r.nextInt(pending.size))
        12 -> runStop() // the executor may lag: a run waits up to 3 s for the engine before it, and the main thread goes on
        else -> {
          // The main thread runs what is queued, then is idle.
          while (queue.isNotEmpty()) handle(queue.removeFirst())
          idleCheck()
        }
      }
    }
  }

  @Test fun whileArmedTheBlockHoldsTheTrafficWheneverNoTunnelIsUp() {
    for (seed in 1..4000) play(seed)
  }
}
