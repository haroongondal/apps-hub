package android.net;

import android.os.Parcelable;
import java.io.File;
import java.util.List;
import java.util.Set;

// Stand-in: signatures only. Parsing throws: a test that needs a real Uri needs Android.
public abstract class Uri implements Parcelable, Comparable<Uri> {
  public Uri() {}
  public static Uri parse(String uriString) { throw jvmcheck.Stubs.called(); }
  public static Uri fromFile(File file) { throw jvmcheck.Stubs.called(); }
  public static Uri fromParts(String scheme, String ssp, String fragment) { throw jvmcheck.Stubs.called(); }
  public static String encode(String s) { throw jvmcheck.Stubs.called(); }
  public static String decode(String s) { throw jvmcheck.Stubs.called(); }
  public abstract String getScheme();
  public abstract String getAuthority();
  public abstract String getHost();
  public abstract int getPort();
  public abstract String getPath();
  public abstract String getEncodedPath();
  public abstract String getQuery();
  public abstract String getFragment();
  public abstract String getLastPathSegment();
  public abstract List<String> getPathSegments();
  public abstract String getSchemeSpecificPart();
  public String getQueryParameter(String key) { throw jvmcheck.Stubs.called(); }
  public Set<String> getQueryParameterNames() { throw jvmcheck.Stubs.called(); }
  public Builder buildUpon() { throw jvmcheck.Stubs.called(); }
  public abstract String toString();

  public static final class Builder {
    public Builder() { throw jvmcheck.Stubs.called(); }
    public Builder scheme(String scheme) { throw jvmcheck.Stubs.called(); }
    public Builder authority(String authority) { throw jvmcheck.Stubs.called(); }
    public Builder path(String path) { throw jvmcheck.Stubs.called(); }
    public Builder appendPath(String segment) { throw jvmcheck.Stubs.called(); }
    public Builder appendEncodedPath(String segment) { throw jvmcheck.Stubs.called(); }
    public Builder appendQueryParameter(String key, String value) { throw jvmcheck.Stubs.called(); }
    public Builder fragment(String fragment) { throw jvmcheck.Stubs.called(); }
    public Uri build() { throw jvmcheck.Stubs.called(); }
  }
}
