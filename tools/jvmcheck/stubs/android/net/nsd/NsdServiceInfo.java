package android.net.nsd;

import java.net.InetAddress;
import java.util.List;
import java.util.Map;

// Stand-in: signatures only. Every method throws.
public final class NsdServiceInfo {
  public NsdServiceInfo() { throw jvmcheck.Stubs.called(); }
  public String getServiceName() { throw jvmcheck.Stubs.called(); }
  public String getServiceType() { throw jvmcheck.Stubs.called(); }
  public InetAddress getHost() { throw jvmcheck.Stubs.called(); }
  public List<InetAddress> getHostAddresses() { throw jvmcheck.Stubs.called(); }
  public int getPort() { throw jvmcheck.Stubs.called(); }
  public Map<String, byte[]> getAttributes() { throw jvmcheck.Stubs.called(); }
}
