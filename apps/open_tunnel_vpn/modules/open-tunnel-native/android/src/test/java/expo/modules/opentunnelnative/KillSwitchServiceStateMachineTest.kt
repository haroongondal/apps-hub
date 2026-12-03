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
 * through main-thread posts and RELEASE intents that may come late (after a relay switch). The owner connects with the switch
 * on or off, disconnects, and the app moves to another relay after a drop without stopping first.
 *
 * Whenever the main thread is idle: while the block is armed and no tunnel of the current engine is up, the live interface is
 * the block, which keeps every app but TunnelWall off the network; the switch is armed exactly when a tunnel connected with
 * it on and no Disconnect, revoke or start with it off came since (unless Android refused the block, and then the app is told
 * it is not blocking); with the switch off or lifted no block is left; and the app is never told it is blocking while no
 * interface holds the traffic.
 */
class KillSwitchServiceStateMachineTest {
  private sealed class Iface {
    data class Block(val fd: Int) : Iface()
    data class Engine(val session: Long) : Iface()
    object Other : Iface()
  }

  private enum class Phase { STARTING, ESTABLISHED, CONNECTED, REASSERTING, DEAD }

  private class Session(val id: Long) {
    var phase = Phase.STARTING
    var revoked = false
  }

  private sealed class Msg {
    data class Start(val killSwitch: Boolean) : Msg()
    object Stop : Msg()
    data class Release(val session: Long, val revoked: Boolean) : Msg()
    object Implicit : Msg()
    object Revoke : Msg()
    // `from` is the engine the service had when the status was posted (TunnelEventBus calls the listener on the poster's thread).
    class Status(val state: String, val from: Session?) : Msg() { override fun toString() = "Status($state from ${from?.id})" }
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
    var wantBlock = false // the rule in words: a tunnel connected with the switch on, and no Disconnect, revoke or start with the switch off since // the app's view: the tunnel was up before this error, so it moves to another relay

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
    fun stopEngine(s: Session?) {
      if (s == null) return
      if (s.phase != Phase.DEAD) s.phase = Phase.DEAD
      if (live == Iface.Engine(s.id)) live = null
    }
    fun endService() { running = false; releaseBlock(); stopEngine(engine); engine = null }
    fun failStart() {
      engine = null
      if (armed && holdBlock()) return
      endService()
    }
    fun startEngine() {
      if (blockFd != null) engineStartedSinceBlock = true
      if (r.nextInt(8) == 0) { trace += "  config refused"; failStart(); return }
      val s = Session(++sessions)
      engine = s
    }
    fun onEngineStatus(state: String) {
      if (state == TunnelStatus.CONNECTED) setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.CONNECTED))
      if (!KillSwitch.holdsBlock(armed, state)) releaseBlock()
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
          if (armed) holdBlock()
          stopEngine(engine)
          engine = null
          startEngine()
        }
        Msg.Stop -> {
          create()
          wantBlock = false
          setArmed(KillSwitch.next(armed, killSwitchEnabled, KillSwitchEvent.USER_STOP))
          releaseBlock()
          stopEngine(engine)
          engine = null
          endService()
        }
        is Msg.Release -> {
          create()
          if (ServiceContracts.isStaleRelease(engine?.id, m.session)) return
          if (m.revoked) wantBlock = false
          stopEngine(engine)
          engine = null
          setArmed(KillSwitch.next(armed, killSwitchEnabled, if (m.revoked) KillSwitchEvent.ENGINE_REVOKED else KillSwitchEvent.ENGINE_ENDED))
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
          stopEngine(engine)
          engine = null
          endService()
        }
        is Msg.Status -> if (running && KillSwitch.fromCurrentEngine(m.from, engine)) {
          if (m.state == TunnelStatus.CONNECTED && killSwitchEnabled) wantBlock = true
          onEngineStatus(m.state)
        }
      }
    }

    fun idleCheck() {
      if (running && armed != wantBlock) fail("armed is $armed, but the switch should be ${if (wantBlock) "armed" else "off"}")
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
      val wasUp = s.phase == Phase.CONNECTED || s.phase == Phase.REASSERTING
      when (s.phase) {
        Phase.STARTING -> when (r.nextInt(4)) {
          0 -> { // refused or timed out before its tunnel came up
            s.phase = Phase.DEAD
            queue += Msg.Status(TunnelStatus.ERROR, s); queue += Msg.Release(s.id, false)
          }
          else -> { s.phase = Phase.ESTABLISHED; establish(Iface.Engine(s.id)); trace += "  engine ${s.id} tunnel up" }
        }
        Phase.ESTABLISHED -> if (r.nextInt(4) == 0) {
          stopEngine(s)
          queue += Msg.Status(TunnelStatus.ERROR, s); queue += Msg.Release(s.id, false)
        } else {
          s.phase = Phase.CONNECTED; queue += Msg.Status(TunnelStatus.CONNECTED, s)
        }
        Phase.CONNECTED -> when (r.nextInt(3)) {
          0 -> { s.phase = Phase.REASSERTING; queue += Msg.Status(TunnelStatus.REASSERTING, s) }
          else -> { // dropped: fail() stops the engine, then posts error and RELEASE(hold)
            stopEngine(s)
            trace += "  engine ${s.id} dropped"
            queue += Msg.Status(TunnelStatus.ERROR, s); queue += Msg.Release(s.id, false)
            sinceConnected = wasUp
          }
        }
        Phase.REASSERTING -> if (r.nextBoolean()) { s.phase = Phase.CONNECTED; queue += Msg.Status(TunnelStatus.CONNECTED, s) } else {
          stopEngine(s)
          queue += Msg.Status(TunnelStatus.ERROR, s); queue += Msg.Release(s.id, false)
          sinceConnected = true
        }
        Phase.DEAD -> Unit
      }
    }

    repeat(200) {
      when (r.nextInt(14)) {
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
              s.phase = Phase.DEAD; s.revoked = true
              queue += Msg.Status(TunnelStatus.DISCONNECTED, s); queue += Msg.Release(s.id, true)
            }
            else -> Unit
          }
        }
        9 -> if (r.nextInt(4) == 0) { // the process dies: its descriptors close, queued work is lost
          trace += "process died (always-on $alwaysOn)"
          if (live is Iface.Block || live is Iface.Engine) live = null
          queue.clear(); running = false; engine = null; blockFd = null; published = false; refusedBlock = false
          armed = false
          if (alwaysOn) queue += Msg.Implicit
        }
        10 -> if (r.nextInt(5) == 0) alwaysOn = !alwaysOn
        else -> {
          // The main thread runs what is queued, then is idle.
          while (queue.isNotEmpty()) handle(queue.removeFirst())
          idleCheck()
        }
      }
    }
  }

  @Test fun whileArmedTheBlockHoldsTheTrafficWheneverNoTunnelIsUp() {
    for (seed in 1..3000) play(seed)
  }
}
