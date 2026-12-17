package android.database;

// Stand-in: signatures only. Every method throws: building rows needs Android.
public class MatrixCursor extends AbstractCursor {
  public MatrixCursor(String[] columnNames) { throw jvmcheck.Stubs.called(); }
  public MatrixCursor(String[] columnNames, int initialCapacity) { throw jvmcheck.Stubs.called(); }
  public void addRow(Object[] columnValues) { throw jvmcheck.Stubs.called(); }
  public void addRow(Iterable<?> columnValues) { throw jvmcheck.Stubs.called(); }
  public RowBuilder newRow() { throw jvmcheck.Stubs.called(); }
  public int getCount() { throw jvmcheck.Stubs.called(); }
  public String[] getColumnNames() { throw jvmcheck.Stubs.called(); }
  public String getString(int column) { throw jvmcheck.Stubs.called(); }
  public short getShort(int column) { throw jvmcheck.Stubs.called(); }
  public int getInt(int column) { throw jvmcheck.Stubs.called(); }
  public long getLong(int column) { throw jvmcheck.Stubs.called(); }
  public float getFloat(int column) { throw jvmcheck.Stubs.called(); }
  public double getDouble(int column) { throw jvmcheck.Stubs.called(); }
  public boolean isNull(int column) { throw jvmcheck.Stubs.called(); }

  public class RowBuilder {
    public RowBuilder add(Object columnValue) { throw jvmcheck.Stubs.called(); }
    public RowBuilder add(String columnName, Object value) { throw jvmcheck.Stubs.called(); }
  }
}
