package expo.modules.nexuslinks.android

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import expo.modules.nexuslinks.core.Connection
import expo.modules.nexuslinks.core.Net

object PhoneNetwork {
  // All networks, not the active one: Android answers null for that while it holds back this app's own data, and AI hub does the sending.
  @Suppress("DEPRECATION")
  fun online(context: Context): Boolean? = Connection.check({ Log.w("NexusLinks", "Could not read the phone's networks", it) }) {
    val manager = context.getSystemService(ConnectivityManager::class.java)
    manager.allNetworks.mapNotNull { manager.getNetworkCapabilities(it) }
      .map { Net(it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET), it.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) }
  }
}
