package android.app;

import android.content.ContextWrapper;
import android.content.Intent;
import android.os.Bundle;

// Stand-in: the Activity members our pure checks read. Every method throws.
public class Activity extends ContextWrapper {
  public static final int RESULT_CANCELED = 0;
  public static final int RESULT_OK = -1;
  public Activity() { super(null); }
  protected void onCreate(Bundle savedInstanceState) { throw jvmcheck.Stubs.called(); }
  public String getCallingPackage() { throw jvmcheck.Stubs.called(); }
  public Intent getIntent() { throw jvmcheck.Stubs.called(); }
  public void setResult(int resultCode) { throw jvmcheck.Stubs.called(); }
  public void setResult(int resultCode, Intent data) { throw jvmcheck.Stubs.called(); }
  public void startActivityForResult(Intent intent, int requestCode) { throw jvmcheck.Stubs.called(); }
  public void finish() { throw jvmcheck.Stubs.called(); }
}
