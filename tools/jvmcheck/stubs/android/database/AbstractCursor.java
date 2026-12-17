package android.database;

// Stand-in: signatures only. Every method throws.
public abstract class AbstractCursor implements Cursor {
  public AbstractCursor() {}
  public int getPosition() { throw jvmcheck.Stubs.called(); }
  public boolean move(int offset) { throw jvmcheck.Stubs.called(); }
  public boolean moveToPosition(int position) { throw jvmcheck.Stubs.called(); }
  public boolean moveToFirst() { throw jvmcheck.Stubs.called(); }
  public boolean moveToLast() { throw jvmcheck.Stubs.called(); }
  public boolean moveToNext() { throw jvmcheck.Stubs.called(); }
  public boolean moveToPrevious() { throw jvmcheck.Stubs.called(); }
  public boolean isAfterLast() { throw jvmcheck.Stubs.called(); }
  public int getColumnIndex(String columnName) { throw jvmcheck.Stubs.called(); }
  public int getColumnIndexOrThrow(String columnName) { throw jvmcheck.Stubs.called(); }
  public String getColumnName(int columnIndex) { throw jvmcheck.Stubs.called(); }
  public int getColumnCount() { throw jvmcheck.Stubs.called(); }
  public byte[] getBlob(int columnIndex) { throw jvmcheck.Stubs.called(); }
  public int getType(int columnIndex) { throw jvmcheck.Stubs.called(); }
  public void close() { throw jvmcheck.Stubs.called(); }
  public boolean isClosed() { throw jvmcheck.Stubs.called(); }
}
