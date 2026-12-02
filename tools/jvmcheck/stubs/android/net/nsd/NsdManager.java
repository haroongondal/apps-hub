package android.net.nsd;

// Stand-in: signatures only (listener shapes and protocol value as on Android). Every method throws.
public final class NsdManager {
  public static final int PROTOCOL_DNS_SD = 0x0001;
  public static final int FAILURE_INTERNAL_ERROR = 0;
  public static final int FAILURE_ALREADY_ACTIVE = 3;
  public static final int FAILURE_MAX_LIMIT = 4;
  private NsdManager() {}
  public void discoverServices(String serviceType, int protocolType, DiscoveryListener listener) { throw jvmcheck.Stubs.called(); }
  public void stopServiceDiscovery(DiscoveryListener listener) { throw jvmcheck.Stubs.called(); }
  public void resolveService(NsdServiceInfo serviceInfo, ResolveListener listener) { throw jvmcheck.Stubs.called(); }
  public void stopServiceResolution(ResolveListener listener) { throw jvmcheck.Stubs.called(); }

  public interface DiscoveryListener {
    void onStartDiscoveryFailed(String serviceType, int errorCode);
    void onStopDiscoveryFailed(String serviceType, int errorCode);
    void onDiscoveryStarted(String serviceType);
    void onDiscoveryStopped(String serviceType);
    void onServiceFound(NsdServiceInfo serviceInfo);
    void onServiceLost(NsdServiceInfo serviceInfo);
  }

  public interface ResolveListener {
    void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode);
    void onServiceResolved(NsdServiceInfo serviceInfo);
  }
}
