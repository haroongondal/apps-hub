package android.content.pm;

// Stand-in: Android's public fields.
public final class ProviderInfo extends ComponentInfo {
  public String authority;
  public String readPermission;
  public String writePermission;
  public boolean grantUriPermissions;
}
