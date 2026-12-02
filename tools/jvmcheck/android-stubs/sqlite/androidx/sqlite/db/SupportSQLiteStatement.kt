// Stand-in copied from androidx/androidx main (sqlite, androidMain): declarations only, default bodies throw.
package androidx.sqlite.db
public interface SupportSQLiteStatement : SupportSQLiteProgram {
    public fun execute()
    public fun executeUpdateDelete(): Int
    public fun executeInsert(): Long
    public fun simpleQueryForLong(): Long
    public fun simpleQueryForString(): String?
}
