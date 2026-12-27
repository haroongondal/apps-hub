package expo.modules.netlenscore

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.LinkProperties
import android.net.NetworkCapabilities
import android.net.RouteInfo
import android.os.Build
import java.net.InetAddress
import java.net.Socket
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

/** FR-1 native interface facts. */
data class NetLensInterface(val localIp: String, val cidrPrefix: Int, val gatewayIp: String?)

/** A route of the default VPN; [unicast] is false for one that sends addresses around the tunnel. */
data class VpnRoute(val prefixLength: Int, val matches: Boolean, val unicast: Boolean)

/**
 * FR-1: active-interface detection.
 *
 * Modern path (AGENTS.md #6): ConnectivityManager.getActiveNetwork() +
 * getLinkProperties(network) → IPv4 LinkAddress + default-route gateway.
 * NEVER deprecated WifiManager.getConnectionInfo().ipAddress.
 * Only Wi-Fi, Ethernet or the phone's own hotspot counts: with none there is
 * nothing to scan. NFR-3 fallback: raw java.net.NetworkInterface when there is no ConnectivityManager
 * to ask, with gateway reported as null.
 */
object PlatformNetwork {

  fun detect(context: Context?): NetLensInterface? {
    val connectivityManager = context?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      ?: return detectViaNetworkInterfaces()
    detectViaConnectivityManager(connectivityManager)?.let { return it }
    // The phone's own hotspot is no Network to ConnectivityManager, only an interface.
    val online = connectivityManager.activeNetwork != null
    return detectViaNetworkInterfaces { name, address -> isHotspot(online, name, address) }
  }

  /** Only with no active network, so a VPN or the mobile network can never pass for a hotspot. */
  fun isHotspot(hasActiveNetwork: Boolean, interfaceName: String, address: InetAddress): Boolean =
    !hasActiveNetwork && HOTSPOT_NAME.matches(interfaceName) && address is Inet4Address && address.isSiteLocalAddress

  private val HOTSPOT_NAME = Regex("(wlan|swlan|softap|ap)\\d*")

  private fun detectViaConnectivityManager(connectivityManager: ConnectivityManager): NetLensInterface? {
    // Never the VPN or the mobile network: a sweep of those lists devices that do not exist.
    val activeNetwork: Network = lanOnly(connectivityManager) ?: return null
    val linkProperties: LinkProperties = connectivityManager.getLinkProperties(activeNetwork)
      ?: return null

    val ipv4Address = linkProperties.linkAddresses
      .firstOrNull { it.address is Inet4Address && !(it.address as Inet4Address).isLoopbackAddress }
      ?: return null

    val gateway = linkProperties.routes
      .firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }
      ?.gateway
      ?.hostAddress

    val localIp = (ipv4Address.address as Inet4Address).hostAddress ?: return null
    if (localIp.isBlank()) return null
    return NetLensInterface(localIp = localIp, cidrPrefix = ipv4Address.prefixLength, gatewayIp = gateway)
  }

  /**
   * The Wi-Fi/Ethernet network, even when a VPN is the default: probes routed into a VPN get answers for
   * addresses where no device exists (a phone behind a VPN reported 135 "hosts" on a 3-host /24).
   */
  fun lanNetwork(cm: ConnectivityManager): Network? = lanOnly(cm) ?: cm.activeNetwork

  @Suppress("DEPRECATION") // allNetworks: a one-shot lookup; a NetworkCallback would need lifecycle plumbing
  private fun lanOnly(cm: ConnectivityManager): Network? =
    pickLan(cm.activeNetwork, cm.allNetworks.asList()) { n ->
      cm.getNetworkCapabilities(n)?.let {
        !it.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
          (it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
      } == true
    }

  fun <T> pickLan(active: T?, all: List<T>, isLan: (T) -> Boolean): T? = active?.takeIf(isLan) ?: all.firstOrNull(isLan)

  /** The closest route wins, as in the kernel's lookup. */
  fun vpnTakes(routes: List<VpnRoute>): Boolean = routes.filter { it.matches }.maxByOrNull { it.prefixLength }?.unicast == true

  /**
   * True when the phone's VPN refuses a Wi-Fi socket and carries [ip] itself. The VPN then answers for addresses
   * where nothing exists, so a sweep must not run.
   */
  fun vpnCarries(context: Context?, ip: String): Boolean {
    val cm = context?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
    val lan = lanOnly(cm) ?: return false
    if (runCatching { lan.socketFactory.createSocket().close() }.isSuccess) return false
    val active = cm.activeNetwork ?: return false
    if (cm.getNetworkCapabilities(active)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) != true) return false
    val address = runCatching { InetAddress.getByName(ip) }.getOrNull() ?: return false
    return vpnTakes(
      cm.getLinkProperties(active)?.routes.orEmpty().map {
        VpnRoute(it.destination.prefixLength, it.matches(address), Build.VERSION.SDK_INT < 33 || it.type == RouteInfo.RTN_UNICAST)
      },
    )
  }

  /** Sockets for private (LAN) targets bound to [lanNetwork]; internet targets keep the default route. */
  fun socketFactoryFor(context: Context?, ip: String): () -> Socket {
    val cm = context?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    val lan = cm?.let(::lanNetwork)
    val addr = runCatching { InetAddress.getByName(ip) }.getOrNull()
    val isPrivate = addr != null && (addr.isSiteLocalAddress || addr.isLinkLocalAddress)
    // Inside a VPN that doesn't allow bypass, binding to Wi-Fi fails (EPERM); the system route then decides,
    // which keeps the LAN on Wi-Fi when the VPN excludes local routes (seen with OpenTunnel on HyperOS).
    return if (lan != null && isPrivate) ({ runCatching { lan.socketFactory.createSocket() }.getOrElse { Socket() } }) else ({ Socket() })
  }

  private fun detectViaNetworkInterfaces(
    accept: (String, InetAddress) -> Boolean = { _, _ -> true },
  ): NetLensInterface? {
    return runCatching {
      Collections.list(NetworkInterface.getNetworkInterfaces()).asSequence()
        .filter { it.isUp && !it.isLoopback }
        .flatMap { nic -> nic.interfaceAddresses.asSequence().filter { accept(nic.name, it.address) } }
        .firstOrNull { it.address is Inet4Address && it.networkPrefixLength.toInt() in 0..32 }
        ?.let { address ->
          val ip = (address.address as Inet4Address).hostAddress ?: return@let null
          if (ip.isBlank()) null
          else NetLensInterface(
            localIp = ip,
            cidrPrefix = address.networkPrefixLength.toInt(),
            gatewayIp = null, // gateway stays unknown on the fallback path
          )
        }
    }.getOrNull()
  }
}
