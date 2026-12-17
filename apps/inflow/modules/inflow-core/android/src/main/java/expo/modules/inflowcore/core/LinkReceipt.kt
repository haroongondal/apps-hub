package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import expo.modules.inflowcore.applink.AppLinkGuard.ExtrasCheck
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** One receipt link (schema v11): the Nexus receipt the owner linked to a transaction. Only the opaque Nexus item id is kept. */
data class ReceiptLink(val txnId: Long, val nexusItem: String, val linkedAt: Long)

/** The receipt links table: at most one Nexus receipt per transaction. The ledger deletes a transaction's link with the transaction. */
interface ReceiptLinkStore {
  fun get(txnId: Long): ReceiptLink?
  /** Replaces the transaction's link, if it had one. */
  fun put(link: ReceiptLink)
  /** False when there was none. */
  fun remove(txnId: Long): Boolean
}

data class LinkReceiptRequest(val nexusItem: String, val txnId: Long)

sealed interface LinkReceiptParse {
  data class Ok(val request: LinkReceiptRequest) : LinkReceiptParse
  data class Rejected(val reason: String) : LinkReceiptParse
}

/**
 * com.haroon.inflow.action.LINK_RECEIPT (packages/app-link-contract/src/links.ts; fixtures/link-receipt-extras.json). Nexus asks, after the
 * owner confirmed "Match to Inflow" on a receipt, to link that receipt to the payment it matched. Two opaque ids only: no amount and no shop
 * text cross, and the screen shows the payment from Inflow's own ledger. Inbound only: Inflow answers with a status and a code. Pure Kotlin.
 */
object LinkReceipt {
  const val ACTION = "com.haroon.inflow.action.LINK_RECEIPT"

  // Equal to the spec in fixtures/link-receipt-extras.json (LinkReceiptTest checks it).
  val SPEC = mapOf(
    "nexusItem" to ExtraSpec(ExtraType.STRING, max = 16, required = true),
    "txnId" to ExtraSpec(ExtraType.LONG, required = true),
  )

  /** Only Nexus sends LINK_RECEIPT: after AppLinkActivityCaller.allowed (same key, startActivityForResult), the verified calling package must be Nexus too. */
  const val NEXUS_PACKAGE = "com.haroon.pdfeditor"

  fun callerAllowed(callingPackage: String?): Boolean = callingPackage == NEXUS_PACKAGE

  /** NEXUS_ITEM_ID in links.ts, library-core's ITEM_ID: 16 lower-case base-36 characters, so it can never carry a path, a query or text. */
  val NEXUS_ITEM = Regex("^[0-9a-z]{16}$")

  // LINK_RECEIPT_RESULTS in links.ts; the screen puts them on the result intent as the ActionResult keys.
  const val STATUS_DONE = "done"
  const val CODE_LINKED = "linked"
  const val STATUS_CANCELLED = "cancelled"
  const val CODE_CANCELLED = "cancelled"

  fun parse(raw: Map<String, Any?>): LinkReceiptParse {
    val extras = when (val check = AppLinkGuard.validateExtras(SPEC, raw)) {
      is ExtrasCheck.Rejected -> return LinkReceiptParse.Rejected(check.reason)
      is ExtrasCheck.Ok -> check.extras
    }
    val item = extras["nexusItem"] as String
    if (!NEXUS_ITEM.matches(item)) return LinkReceiptParse.Rejected("nexusItem is not a Nexus item id")
    val txnId = extras["txnId"] as Long
    if (txnId < 1) return LinkReceiptParse.Rejected("txnId must be 1 or more")
    return LinkReceiptParse.Ok(LinkReceiptRequest(item, txnId))
  }

  /** Only money out that is not an own transfer, the same payments Inflow's debits share offers Nexus. */
  fun linkable(txn: Txn?): Boolean = txn != null && txn.direction == Direction.OUT && !txn.own

  sealed interface Screen {
    /** [replaces] is true when the payment already has a link to another Nexus receipt; Link then replaces it. */
    data class Ask(val txn: Txn, val alreadyThis: Boolean, val replaces: Boolean) : Screen
    object Gone : Screen
    object NotPaidOut : Screen
  }

  fun screen(txn: Txn?, current: ReceiptLink?, request: LinkReceiptRequest): Screen = when {
    txn == null -> Screen.Gone
    !linkable(txn) -> Screen.NotPaidOut
    else -> Screen.Ask(txn, current?.nexusItem == request.nexusItem, current != null && current.nexusItem != request.nexusItem)
  }

  private val DAY = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm", Locale.ENGLISH)

  /** The payment as the screen shows it, label then value, all from Inflow's own ledger (nothing from the asking app). */
  fun lines(txn: Txn, zone: ZoneId): List<Pair<String, String>> = listOfNotNull(
    "Amount" to Briefing.money(txn.currency, txn.amountMinor),
    (txn.label ?: txn.counterparty)?.let { Briefing.clean(it, 80) }?.takeIf { it.isNotEmpty() }?.let { "Paid to" to it },
    "Account" to Briefing.clean(txn.account, 80),
    "Time" to DAY.format(Instant.ofEpochMilli(txn.at).atZone(zone)),
  )

  const val GONE_TEXT ="This payment is no longer in Inflow, so there is nothing to link."
  const val NOT_PAID_OUT_TEXT = "Inflow links receipts only to money you paid out, not to money in or transfers between your own accounts."

  /**
   * The Link tap's write, run by the caller inside one database transaction. The payment is read again (it may have been deleted or marked an
   * own transfer since the screen opened); false writes nothing.
   */
  fun save(ledger: LedgerStore, links: ReceiptLinkStore, request: LinkReceiptRequest, now: Long): Boolean {
    if (!linkable(ledger.get(request.txnId))) return false
    links.put(ReceiptLink(request.txnId, request.nexusItem, now))
    return true
  }

  /** The address that opens a scan in Nexus (expo-router's app/scan/[id].tsx). Null for anything that is not a Nexus item id. */
  fun nexusUri(nexusItem: String): String? = if (NEXUS_ITEM.matches(nexusItem)) "pdfeditor://scan/$nexusItem" else null

  // What "Receipt in Nexus" answers JS.
  const val OPENED = "opened"
  const val MISSING = "missing"
  const val NO_LINK = "none"

  /**
   * The sender rule for "Receipt in Nexus": nothing opens unless [trusted] says the explicit intent for that address resolves to Nexus with our
   * signature; a refusal or a failed start is MISSING ("Nexus isn't on this phone"), never a chooser or an implicit intent. A stored value that
   * is not a Nexus item id opens nothing.
   */
  inline fun open(link: ReceiptLink?, trusted: (String) -> Boolean, start: (String) -> Unit): String {
    val uri = link?.let { nexusUri(it.nexusItem) } ?: return NO_LINK
    if (!trusted(uri)) return MISSING
    return try {
      start(uri)
      OPENED
    } catch (e: RuntimeException) {
      MISSING
    }
  }
}

/**
 * What the Link tap may do. Nothing is written until [unlocked] was called (the caller does that only after Inflow's fingerprint prompt
 * succeeded) and the owner taps Link; one tap writes one link, a second writes none. [save] returns false when the payment can no longer be linked.
 */
class LinkReceiptFlow(val request: LinkReceiptRequest, private val save: () -> Boolean) {
  sealed interface Outcome {
    object Linked : Outcome
    object Locked : Outcome
    object AlreadyLinked : Outcome
    object Gone : Outcome
    object Failed : Outcome
  }

  private var open = false
  private var linked = false

  fun unlocked() {
    open = true
  }

  fun link(): Outcome {
    if (!open) return Outcome.Locked
    if (linked) return Outcome.AlreadyLinked
    return try {
      if (!save()) return Outcome.Gone
      linked = true
      Outcome.Linked
    } catch (e: Exception) {
      Outcome.Failed
    }
  }
}
