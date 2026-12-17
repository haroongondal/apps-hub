// Stand-in copied from androidx/androidx main (sqlite, androidMain): declarations only, default bodies throw.
package androidx.sqlite.db
import java.io.Closeable
public interface SupportSQLiteProgram : Closeable {
    public fun bindNull(index: Int)
    public fun bindLong(index: Int, value: Long)
    public fun bindDouble(index: Int, value: Double)
    public fun bindString(index: Int, value: String)
    public fun bindBlob(index: Int, value: ByteArray)
    public fun clearBindings()
}
