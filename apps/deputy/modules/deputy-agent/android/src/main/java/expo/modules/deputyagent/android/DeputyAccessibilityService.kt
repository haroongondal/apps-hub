package expo.modules.deputyagent.android

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Rect
import android.os.SystemClock
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import expo.modules.deputyagent.core.DeviceRules
import expo.modules.deputyagent.core.NodeRef
import expo.modules.deputyagent.core.Policy
import expo.modules.deputyagent.core.StartScreen
import expo.modules.deputyagent.core.TreeDump
import expo.modules.deputyagent.core.TrustLevel

class DeputyAccessibilityService : AccessibilityService() {
  // Spikes S3, S9: this runs again on rebinds without process death, so it must not reset a run.
  override fun onServiceConnected() {
    instance = this
    AgentRuntime.init(this)
    DeputyWidget.refresh(this)   // it says "Deputy is off" while the service is
    if (AgentRuntime.active) {
      StopChip.show(this)
      AgentRuntime.pendingGate()?.let { StopChip.gate(this, it) }
    }
  }

  override fun onUnbind(intent: Intent?): Boolean {
    if (instance === this) instance = null
    DeputyWidget.refresh(this)
    return super.onUnbind(intent)
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    val pkg = event?.packageName?.toString() ?: return
    if (pkg == packageName) return
    val now = SystemClock.elapsedRealtime()
    // Rule 2: a heads-up's window belongs to System UI, so screenshots wait out one from a blocked app.
    if (event.eventType != AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED) lastEventAt = now
    else if (OwnerStore.trust(this).level(pkg) == TrustLevel.BLOCKED) blockedNoticeAt = now
  }

  override fun onInterrupt() = Unit

  /** The window of the app in front (DeviceRules.front), whatever overlay has the focus. */
  fun front(all: List<AccessibilityWindowInfo> = windows): AccessibilityWindowInfo? {
    val display = getSystemService(WindowManager::class.java).maximumWindowMetrics.bounds.bounds()
    return DeviceRules.front(
      all.map { w ->
        DeviceRules.Pane(
          active = w.isActive,
          overlay = w.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY,
          app = w.type == AccessibilityWindowInfo.TYPE_APPLICATION && !w.isInPictureInPictureMode,
          full = w.type == AccessibilityWindowInfo.TYPE_SYSTEM && StartScreen.fills(Rect().also(w::getBoundsInScreen).bounds(), display),
          layer = w.layer,
        )
      },
    )?.let(all::get)
  }

  /** `rootInActiveWindow`, but never an overlay's. */
  fun frontRoot(): AccessibilityNodeInfo? =
    rootInActiveWindow.let { if (it?.window?.type == AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY) front()?.root else it }

  fun dumpForeground(): DumpResult {
    val root = frontRoot() ?: return DumpResult(null, 0, "No window could be read. Open an app and try again.")
    val pkg = root.packageName?.toString().orEmpty()
    val policy = Policy(trust = OwnerStore.trust(this)::level, allowedApps = null, self = packageName)
    TreeDump.refusal(policy, pkg)?.let { return DumpResult(pkg, 0, it) }
    val nodes = ArrayList<NodeRef>()
    flatten(root, nodes)
    return DumpResult(pkg, nodes.size, TreeDump.format(pkg, nodes))
  }

  companion object {
    @Volatile var instance: DeputyAccessibilityService? = null
      private set

    @Volatile var lastEventAt = 0L
      private set

    @Volatile var blockedNoticeAt = -HEADS_UP_MS
      private set

    const val HEADS_UP_MS = 10_000L
  }
}

data class DumpResult(val pkg: String?, val nodes: Int, val text: String)
