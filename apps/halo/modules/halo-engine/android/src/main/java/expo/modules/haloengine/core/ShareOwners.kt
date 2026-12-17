package expo.modules.haloengine.core

import expo.modules.haloengine.applink.SiblingPackages

/** Who owns each share Halo reads. LinkStatus.read is the one place a read is allowed or refused. */
object ShareOwners {
  val OWNER: Map<String, String> = mapOf(
    "com.haroon.netlens.applink" to SiblingPackages.HOMENET,
    "com.haroon.opentunnel.applink" to SiblingPackages.TUNNELWALL,
    "com.haroon.deputy.applink" to SiblingPackages.DEPUTY,
    "com.haroon.inflow.autopilot" to SiblingPackages.INFLOW,
  )
}
