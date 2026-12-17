package android.os;

import java.util.ArrayList;
import java.util.Set;

// Stand-in: signatures only. Every method throws.
public final class Bundle implements Parcelable {
  public Bundle() { throw jvmcheck.Stubs.called(); }
  public Bundle(Bundle b) { throw jvmcheck.Stubs.called(); }
  public Set<String> keySet() { throw jvmcheck.Stubs.called(); }
  public boolean containsKey(String key) { throw jvmcheck.Stubs.called(); }
  public boolean isEmpty() { throw jvmcheck.Stubs.called(); }
  public int size() { throw jvmcheck.Stubs.called(); }
  public Object get(String key) { throw jvmcheck.Stubs.called(); }
  public void remove(String key) { throw jvmcheck.Stubs.called(); }
  public void putString(String key, String value) { throw jvmcheck.Stubs.called(); }
  public void putInt(String key, int value) { throw jvmcheck.Stubs.called(); }
  public void putLong(String key, long value) { throw jvmcheck.Stubs.called(); }
  public void putBoolean(String key, boolean value) { throw jvmcheck.Stubs.called(); }
  public void putDouble(String key, double value) { throw jvmcheck.Stubs.called(); }
  public void putBundle(String key, Bundle value) { throw jvmcheck.Stubs.called(); }
  public void putStringArray(String key, String[] value) { throw jvmcheck.Stubs.called(); }
  public void putStringArrayList(String key, ArrayList<String> value) { throw jvmcheck.Stubs.called(); }
  public String getString(String key) { throw jvmcheck.Stubs.called(); }
  public String getString(String key, String defaultValue) { throw jvmcheck.Stubs.called(); }
  public int getInt(String key) { throw jvmcheck.Stubs.called(); }
  public int getInt(String key, int defaultValue) { throw jvmcheck.Stubs.called(); }
  public long getLong(String key) { throw jvmcheck.Stubs.called(); }
  public long getLong(String key, long defaultValue) { throw jvmcheck.Stubs.called(); }
  public boolean getBoolean(String key) { throw jvmcheck.Stubs.called(); }
  public boolean getBoolean(String key, boolean defaultValue) { throw jvmcheck.Stubs.called(); }
  public double getDouble(String key) { throw jvmcheck.Stubs.called(); }
  public Bundle getBundle(String key) { throw jvmcheck.Stubs.called(); }
  public String[] getStringArray(String key) { throw jvmcheck.Stubs.called(); }
  public ArrayList<String> getStringArrayList(String key) { throw jvmcheck.Stubs.called(); }
}
