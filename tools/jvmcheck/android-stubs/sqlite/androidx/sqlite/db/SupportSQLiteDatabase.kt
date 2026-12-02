// Stand-in copied from androidx/androidx main (sqlite, androidMain): declarations only, default bodies throw.
package androidx.sqlite.db
import android.annotation.SuppressLint
import android.content.ContentValues
import android.database.Cursor
import android.database.SQLException
import android.database.sqlite.SQLiteTransactionListener
import android.os.CancellationSignal
import android.util.Pair
import java.io.Closeable
import java.util.Locale
public interface SupportSQLiteDatabase : Closeable {
    public fun compileStatement(sql: String): SupportSQLiteStatement
    public fun beginTransaction()
    public fun beginTransactionNonExclusive()
    public fun beginTransactionReadOnly(): Unit = TODO("stand-in")
    public fun beginTransactionWithListener(transactionListener: SQLiteTransactionListener)
    public fun beginTransactionWithListenerNonExclusive(
        transactionListener: SQLiteTransactionListener
    )
    @Suppress("ExecutorRegistration")
    public fun beginTransactionWithListenerReadOnly(
        transactionListener: SQLiteTransactionListener
    ): Unit = TODO("stand-in")
    public fun endTransaction()
    public fun setTransactionSuccessful()
    public fun inTransaction(): Boolean
    public val isDbLockedByCurrentThread: Boolean
    public fun yieldIfContendedSafely(): Boolean
    public fun yieldIfContendedSafely(sleepAfterYieldDelayMillis: Long): Boolean
    public val isExecPerConnectionSQLSupported: Boolean
        get() = TODO("stand-in")
    public fun execPerConnectionSQL(
        sql: String,
        @SuppressLint("ArrayReturn") bindArgs: Array<out Any?>?,
    ): Unit = TODO("stand-in")
    public var version: Int
    public val maximumSize: Long
    public fun setMaximumSize(numBytes: Long): Long
    public var pageSize: Long
    public fun query(query: String): Cursor
    public fun query(query: String, bindArgs: Array<out Any?>): Cursor
    public fun query(query: SupportSQLiteQuery): Cursor
    public fun query(query: SupportSQLiteQuery, cancellationSignal: CancellationSignal?): Cursor
    @Throws(SQLException::class)
    public fun insert(table: String, conflictAlgorithm: Int, values: ContentValues): Long
    public fun delete(table: String, whereClause: String?, whereArgs: Array<out Any?>?): Int
    public fun update(
        table: String,
        conflictAlgorithm: Int,
        values: ContentValues,
        whereClause: String?,
        whereArgs: Array<out Any?>?,
    ): Int
    @Throws(SQLException::class) public fun execSQL(sql: String)
    @Throws(SQLException::class) public fun execSQL(sql: String, bindArgs: Array<out Any?>)
    public val isReadOnly: Boolean
    public val isOpen: Boolean
    public fun needUpgrade(newVersion: Int): Boolean
    public val path: String?
    public fun setLocale(locale: Locale)
    public fun setMaxSqlCacheSize(cacheSize: Int)
    public fun setForeignKeyConstraintsEnabled(enabled: Boolean)
    public fun enableWriteAheadLogging(): Boolean
    public fun disableWriteAheadLogging()
    public val isWriteAheadLoggingEnabled: Boolean
    @get:Suppress("NullableCollection") public val attachedDbs: List<Pair<String, String>>?
    public val isDatabaseIntegrityOk: Boolean
}
