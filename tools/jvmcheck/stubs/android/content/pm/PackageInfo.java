package android.content.pm;

// Stand-in: Android's public fields; the constructor throws.
public class PackageInfo {
  public String packageName;
  public String versionName;
  public int versionCode;
  public long firstInstallTime;
  public long lastUpdateTime;
  public ApplicationInfo applicationInfo;
  public ActivityInfo[] activities;
  public ProviderInfo[] providers;
  public Signature[] signatures;
  public SigningInfo signingInfo;
  public String[] requestedPermissions;
  public PackageInfo() { throw jvmcheck.Stubs.called(); }
  public long getLongVersionCode() { throw jvmcheck.Stubs.called(); }
}
