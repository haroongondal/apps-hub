// Stand-in copied from androidx/androidx main (sqlite, androidMain): declarations only, default bodies throw.
package androidx.sqlite.db
public interface SupportSQLiteQuery {
    public val sql: String
    public fun bindTo(statement: SupportSQLiteProgram)
    public val argCount: Int
}
