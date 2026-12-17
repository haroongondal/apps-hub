package expo.modules.inflowcore.android

import expo.modules.inflowcore.core.ReceiptLink
import expo.modules.inflowcore.core.ReceiptLinkStore

/** receipt_links (schema v11). No share, export or AI path reads it: it holds only which Nexus receipt the owner linked to which payment. */
class SqlReceiptLinkStore(private val store: SqlItemStore) : ReceiptLinkStore {
  private val db = store.db

  override fun get(txnId: Long): ReceiptLink? =
    store.query(GET, txnId).use { c -> if (c.moveToFirst()) ReceiptLink(c.getLong(0), c.getString(1), c.getLong(2)) else null }

  override fun put(link: ReceiptLink) = db.execSQL(PUT, arrayOf<Any?>(link.txnId, link.nexusItem, link.linkedAt))

  override fun remove(txnId: Long): Boolean = db.compileStatement(DELETE).use { st ->
    st.bindLong(1, txnId)
    st.executeUpdateDelete() > 0
  }

  companion object {
    internal const val GET = "SELECT txn_id, nexus_item, linked_at FROM receipt_links WHERE txn_id = ?"
    internal const val PUT = "INSERT OR REPLACE INTO receipt_links(txn_id, nexus_item, linked_at) VALUES (?, ?, ?)"
    internal const val DELETE = "DELETE FROM receipt_links WHERE txn_id = ?"
  }
}
