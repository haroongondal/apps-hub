package expo.modules.inflowcore

import expo.modules.inflowcore.android.ShieldWifi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Kept apart from InflowCoreModule: one read for the Pay with Deputy row, nothing else. */
class InflowWifiModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("InflowWifi")

    // True only while TunnelWall's Shields is on and says this network is not trusted; false on any refusal, timeout or bad row.
    // It informs the owner and never changes what Pay with Deputy does.
    AsyncFunction("untrustedWifi") { ->
      appContext.reactContext?.let(ShieldWifi::untrusted) ?: false
    }
  }
}
