package android.content;

import android.database.Cursor;
import android.net.Uri;

// Stand-in: signatures only. Every method throws.
public abstract class ContentResolver {
  public static final String SCHEME_CONTENT = "content";
  public static final String SCHEME_FILE = "file";
  public ContentResolver() {}
  public final Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) { throw jvmcheck.Stubs.called(); }
  public final String getType(Uri url) { throw jvmcheck.Stubs.called(); }
}
