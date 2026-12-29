package expo.modules.inflowcore.core

import java.util.Locale
import kotlin.math.abs

enum class Channel { SMS, SMS_NOTIFICATION, NOTIFICATION, EMAIL_NOTIFICATION, EMAIL }

data class Txn(
  val id: Long, val direction: Direction, val amountMinor: Long, val currency: String, val account: String,
  val counterparty: String?, val txId: String?, val at: Long,
  val own: Boolean, val ownSet: Boolean,   // ownSet = the owner chose `own` by hand; automation never changes it again
  val pairId: Long?, val channels: Set<Channel>,
  val category: String? = null, val label: String? = null, val byAi: Boolean = false,   // set from an AI result; the numbers above never come from it for a pattern txn
  val categorySet: Boolean = false,   // the owner chose `category`; no AI path changes it again
  val asked: Boolean = false,   // "What was this for?" was answered or put away, so it never asks about this one again
  val byRule: Boolean = false,   // `category` came from a CategoryRule (categorySet is true too); a hand choice clears it
  val ruleWords: String? = null,   // the words of the rule that did; null = the name's rule
  val items: Set<Long> = emptySet(),   // the messages it was read from
)

/** Money the AI read in a stock sender's message, kept out of the ledger until the owner stops (SqlStockStore). */
data class HeldMoney(val itemId: Long, val money: AiMoney, val channel: Channel, val at: Long)

interface LedgerStore {
  fun near(direction: Direction, amountMinor: Long, currency: String, from: Long, to: Long): List<Txn>
  /** The first transaction with this Tx ID moving money this way: both legs of a Raast transfer share one ID. */
  fun byTxId(txId: String, direction: Direction): Txn?
  fun get(id: Long): Txn?
  /** Every transaction carrying this pairId, so unlinking reaches the partner whichever side the owner tapped. */
  fun paired(pairId: Long): List<Txn>
  /** The transaction this item is a source of, if any. */
  fun txnOfItem(itemId: Long): Long?
  fun add(p: Parsed, at: Long, own: Boolean, byAi: Boolean = false): Long
  /** Also lowers the transaction's time to `at` when that is earlier: a transaction keeps its earliest source's time. */
  fun addSource(txnId: Long, itemId: Long, channel: Channel, txId: String?, at: Long)
  fun setOwn(id: Long, own: Boolean, ownSet: Boolean, pairId: Long?)
  fun setTxIdIfNull(id: Long, txId: String)
  /** Records `channel` on the transaction sourced by this item, without a new source row (item_id is unique). */
  fun addChannel(itemId: Long, channel: Channel)
  /** Transactions the owner has not decided on and that are not paired: the ones the owner's name may re-label. */
  fun undecided(): List<Txn>
  /** Every distinct account string of known transactions, for Accounts.resolve. */
  fun accounts(): List<String>
  fun setCounterpartyIfNull(id: Long, counterparty: String)
  /** A null label keeps the label already there. A category the owner set stays; the label still updates, except on a payment the rule for its name sorted, which stays under that name. */
  fun setAiDetails(id: Long, category: String, label: String?)
  /** The owner's choice (categorySet = true), by hand or [byRule] ([ruleWords] when it was a rule for words); null clears them all, so the AI fills the category again. */
  fun setCategory(id: Long, category: String?, byRule: Boolean = false, ruleWords: String? = null)
  /** The owner answered or put away "What was this for?" for this payment. */
  fun setAsked(id: Long)
  /** Money out to (or in from) one row of the Money tab's people and shops ([person] is MoneyTotals.partyKey), own transfers left out, oldest first. */
  fun paidTo(person: String, direction: Direction = Direction.OUT): List<Txn>
  /** The payments that way that have a clean name and that the bank calls [counterparty] (any case of A to Z), own transfers left out, oldest first. */
  fun namedUnder(counterparty: String, direction: Direction): List<Txn>
  /** The payments this rule sorted, those marked as an own transfer since then too. */
  fun sortedByRule(rule: CategoryRule): List<Txn>
  /** The transactions with a source message that has every one of these LIKE [terms] (SearchText.likeTerms) in its search text. */
  fun saying(terms: List<String>): Set<Long>
  /** The search text of each source message; a deleted message has none. */
  fun sourceTexts(txnId: Long): List<String>
  fun rules(): List<CategoryRule>
  /** Replaces the rule for the same name or words and direction, if there was one. */
  fun putRule(rule: CategoryRule)
  fun removeRule(rule: CategoryRule)
  /** Transactions with no category, not owner-set and tried fewer than 3 times, newest first. */
  fun uncategorized(limit: Int): List<Txn>
  /** The categoriser sent these and did not categorise them: one more try each. */
  fun categoryTried(ids: List<Long>)
  fun sourceCount(txnId: Long): Int
  /** Removes the transaction, its source rows and its receipt link. */
  fun deleteTxn(id: Long)
  /** The readings kept aside for the same money going the same way. */
  fun heldLike(t: Txn): List<HeldMoney>
  fun dropHeld(itemId: Long)
  /** The Nexus receipt linked to this transaction (LINK_RECEIPT), or null. */
  fun receiptLink(txnId: Long): ReceiptLink?
  /** Replaces the receipt link of link.txnId. */
  fun putReceiptLink(link: ReceiptLink)
  /** A pattern source confirmed an AI transaction: it stops being "by AI". */
  fun clearByAi(id: Long)
  /** The owner's own clean name, written as given (null clears). */
  fun setOwnerLabel(id: Long, label: String?)
  /** Remembers this transaction's source items as deleted by the owner, so neither the backfill nor a late AI result makes the transaction again. Call before deleteTxn. */
  fun blockSources(txnId: Long)
  fun sourceBlocked(itemId: Long): Boolean
  /** Amounts (minor units) of the owner's own-money-out transactions in this category and currency with at >= from, leaving `excludeId` out. */
  fun outHistory(category: String, currency: String, from: Long, excludeId: Long): List<Long>
  /** Every distinct counterparty and clean name of the other transactions: the names already seen. */
  fun knownCounterparties(excludeId: Long): Set<String>
  /** Every transaction, oldest first. */
  fun all(): List<Txn>
  /** Every transaction (own ones too) with `from <= at < to`, oldest first: what the Money tab and the reports add up. */
  fun between(from: Long, to: Long): List<Txn>
  /** Moves every source of `from` onto `to` (to keeps its earliest source's time). */
  fun moveSources(from: Long, to: Long)
  /** Replaces the bank name (a waiting suggestion's title that shows it follows). */
  fun setCounterparty(id: Long, counterparty: String)
}

const val OTHER_ACCOUNT = "Other account"

object Dedup {
  const val MERGE_WINDOW_MS = 10 * 60_000L
  const val COMPLETE_WINDOW_MS = 2 * 60_000L
  /** The AI's reading of a bank message (an SMS, a push) may land a while from the bank's own text. */
  const val AI_WINDOW_MS = 48 * 3_600_000L
  /** A bank email can come days after the payment (it is synced when the owner marks it), never before it. */
  const val EMAIL_LATE_MS = 7 * 86_400_000L
  val EMAIL_CHANNELS = setOf(Channel.EMAIL, Channel.EMAIL_NOTIFICATION)

  /** The bank's own SMS can come well after its email (seen: 16 minutes), so an email's payment may also sit a little after it. */
  const val LATE_TEXT_MS = 2 * 3_600_000L

  /** Where a copy of a payment read from these channels at `at` can sit: up to a week before an email or two hours after it, else two days either way. */
  fun lateWindow(channels: Set<Channel>, at: Long): LongRange =
    if (channels.any { it in EMAIL_CHANNELS }) (at - EMAIL_LATE_MS)..(at + LATE_TEXT_MS) else (at - AI_WINDOW_MS)..(at + AI_WINDOW_MS)

  /**
   * One message per channel describes a payment, so an AI copy must come from a channel the bank's transaction does not have. Except
   * email: UBL mails one payment twice (a pattern reads one, the AI the other), so on the same known account within minutes they are one.
   */
  fun channelsFit(ai: Set<Channel>, bank: Set<Channel>, sameAccount: Boolean, gap: Long): Boolean {
    val both = ai intersect bank
    return both.isEmpty() || (sameAccount && EMAIL_CHANNELS.containsAll(both) && gap <= MERGE_WINDOW_MS)
  }

  private val WORD = Regex("\\p{L}{3,}")

  /** False only when both names are known (a placeholder such as "Others" is not) and share no word: then two payments of one amount are not taken for copies. */
  private fun namesAgree(a: String?, b: String?): Boolean {
    if (a == null || b == null || PlaceholderName.matches(a) || PlaceholderName.matches(b)) return true
    fun words(s: String) = WORD.findAll(s.lowercase(Locale.ROOT)).map { it.value }.toSet()
    return (words(a) intersect words(b)).isNotEmpty()
  }

  /** The AI's row and the bank's are on one account; when the AI did not know the account, the names must agree instead. */
  fun sameParty(aiAccount: String, aiName: String?, bankAccount: String, bankName: String?): Boolean =
    aiAccount == bankAccount || (aiAccount == OTHER_ACCOUNT && namesAgree(aiName, bankName))

  /** The other way round from aiMatch: the AI's row came first and the bank's own text `p` arrives now. */
  fun aiTwin(p: Parsed, channel: Channel, at: Long, candidates: List<Txn>): Txn? = candidates
    .filter {
      it.byAi && !it.ownSet && it.pairId == null && it.direction == p.direction && it.amountMinor == p.amountMinor && it.currency == p.currency &&
        sameParty(it.account, it.counterparty, p.account, p.counterparty) &&
        at in lateWindow(it.channels, it.at) && channelsFit(it.channels, setOf(channel), it.account == p.account, abs(at - it.at))
    }
    .minWithOrNull(compareBy<Txn>({ abs(at - it.at) }, { it.id }))

  /**
   * The AI read a payment that the bank's own text (an SMS or email pattern) already made: same money, same way, an account the AI
   * did not know (OTHER_ACCOUNT) or the same one, inside lateWindow, from a channel that transaction does not have yet.
   */
  fun aiMatch(p: Parsed, channel: Channel, at: Long, candidates: List<Txn>): Long? {
    val window = lateWindow(setOf(channel), at)
    return candidates
      .filter {
        !it.byAi && it.direction == p.direction && it.amountMinor == p.amountMinor && it.currency == p.currency &&
          sameParty(p.account, p.counterparty, it.account, it.counterparty) && it.at in window && channelsFit(setOf(channel), it.channels, it.account == p.account, abs(at - it.at))
      }
      .minWithOrNull(compareBy<Txn>({ abs(at - it.at) }, { it.id }))
      ?.id
  }

  /**
   * UBL mails one Raast transfer twice: once with a Transaction ID, and hours later without one, giving only the day. So a mail and a
   * UBL transaction for the same money on the same account and day are one payment when exactly one of them has an ID. Two transfers
   * of one amount in a day keep their two rows, because each has its own ID; the later mail goes to the one with the fewest messages.
   */
  fun ublSecondMail(p: Parsed, channel: Channel, sameDay: List<Txn>, sources: (Long) -> Int): Long? {
    if (channel !in EMAIL_CHANNELS || !p.account.startsWith("UBL ") || p.direction != Direction.OUT) return null
    return sameDay
      .filter {
        !it.byAi && it.direction == p.direction && it.amountMinor == p.amountMinor && it.currency == p.currency && it.account == p.account &&
          (p.txId == null) != (it.txId == null) && (it.txId != null || EMAIL_CHANNELS.containsAll(it.channels))
      }
      .minWithOrNull(compareBy<Txn>({ sources(it.id) }, { it.id }))
      ?.id
  }

  fun match(p: Parsed, channel: Channel, at: Long, candidates: List<Txn>, byTxId: Txn?): Long? {
    // Raast gives both legs of one transfer the same ID, so an ID match must also be the same money moving the same way.
    if (p.txId != null && byTxId != null && byTxId.direction == p.direction && byTxId.amountMinor == p.amountMinor && byTxId.currency == p.currency) return byTxId.id
    return candidates
      .filter {
        it.direction == p.direction && it.amountMinor == p.amountMinor && it.currency == p.currency && it.account == p.account &&
          abs(at - it.at) <= MERGE_WINDOW_MS && channel !in it.channels &&
          !(p.txId != null && it.txId != null && p.txId != it.txId)
      }
      .minWithOrNull(compareBy<Txn>({ abs(at - it.at) }, { it.id }))
      ?.id
  }
}

object OwnTransfer {
  const val PAIR_WINDOW_MS = 30 * 60_000L
  private val NOT_LETTER = Regex("[^\\p{L} ]")
  private val SPACES = Regex("\\s+")

  /** R38: equal after normalising, or owner name followed by exactly one bank tag token. */
  val BANK_TAGS = setOf("NAYAPAY", "SADAPAY", "JAZZCASH", "EASYPAISA", "UPAISA", "TMB", "MMBL", "BAF", "BAFL")
  private val BIC = Regex("^[A-Z]{4,}PK[A-Z0-9]{2,}$")

  fun nameMatches(counterparty: String?, ownerName: String?): Boolean {
    val a = normalize(counterparty)
    val owner = normalize(ownerName)
    if (a.isBlank() || owner.isBlank()) return false
    if (a == owner) return true
    if (!a.startsWith("$owner ")) return false
    val tag = a.removePrefix("$owner ")
    return ' ' !in tag && (tag in BANK_TAGS || BIC.matches(counterparty!!.trim().substringAfterLast(' ').uppercase(Locale.ROOT)))
  }

  /** One word that is a wallet's or a bank's: a tag ("JAZZCASH") or a bank code ("MUCBPKKKRTG"). */
  fun isBankWord(word: String): Boolean = word.uppercase(Locale.ROOT).let { it in BANK_TAGS || BIC.matches(it) }

  private fun normalize(s: String?): String =
    (s ?: "").uppercase(Locale.ROOT).replace(NOT_LETTER, "").replace(SPACES, " ").trim()
}

/** `onNewTxn(txnId, itemId)` runs once for each transaction a message made, never for one that only gained a source. It must not throw. */
class Ledger(
  private val store: LedgerStore, private val ownerName: () -> String?,
  private val onNewTxn: (txnId: Long, itemId: Long) -> Unit = { _, _ -> },
) {
  private val whatFor = WhatFor(store)

  private companion object {
    /** One bank reference is one payment: copies sharing it fold together if they are within a month. */
    const val REF_WINDOW_MS = 31 * 86_400_000L
  }

  fun onItem(itemId: Long, text: String, channel: Channel, arrived: Long): Long? {
    if (store.sourceBlocked(itemId)) return null
    val p = Accounts.resolve(BankParser.parse(text) ?: return null, store.accounts())
    // An AI-only transaction on this item would block the pattern: the bank's numbers replace it (unless the owner decided on it).
    var replaced: Txn? = null   // its category, label and own mark carry over to the transaction that takes its place
    var link: ReceiptLink? = null   // and its Nexus receipt link, read before deleteTxn takes it
    store.txnOfItem(itemId)?.let { existing ->
      val t = store.get(existing)
      if (t == null || !t.byAi || t.ownSet || store.sourceCount(existing) != 1) return null
      replaced = t
      link = store.receiptLink(existing)
      store.deleteTxn(existing)
    }
    // An email states when the money moved and may arrive days later: that time is the payment's. A stated time after arrival is a wrong clock.
    val stated = p.at?.takeIf { it < arrived }
    val at = stated ?: arrived
    val w = Dedup.MERGE_WINDOW_MS
    fun hitNear(t: Long, byTxId: Txn?): Long? {
      val near = store.near(p.direction, p.amountMinor, p.currency, t - w, t + w)
      return Dedup.match(p, channel, t, near, byTxId) ?: completes(p, t, near)
    }
    val hit = hitNear(at, p.txId?.let { store.byTxId(it, p.direction) }) ?: stated?.let { hitNear(arrived, null) }
      ?: BankParser.dayOf(at).let { d -> Dedup.ublSecondMail(p, channel, store.near(p.direction, p.amountMinor, p.currency, d.first, d.last), store::sourceCount) }
    val id = if (hit != null) {
      store.addSource(hit, itemId, channel, p.txId, at)
      if (store.get(hit)?.byAi == true) store.clearByAi(hit)
      p.txId?.let { store.setTxIdIfNull(hit, it) }
      p.counterparty?.let { store.setCounterpartyIfNull(hit, it) }
      // A name that arrives by merging can make the transaction an own transfer, as it would have when the name came first.
      store.get(hit)?.let { t ->
        if (!t.own && !t.ownSet && t.pairId == null && OwnTransfer.nameMatches(t.counterparty, ownerName())) store.setOwn(hit, true, false, null)
      }
      hit
    } else {
      val added = store.add(p, at, OwnTransfer.nameMatches(p.counterparty, ownerName()))
      store.addSource(added, itemId, channel, p.txId, at)
      pair(added, p, at)
      // The AI may have read the bank's email or push first: its row is this same payment, so it folds in here.
      val near = store.near(p.direction, p.amountMinor, p.currency, at - Dedup.AI_WINDOW_MS, at + Dedup.EMAIL_LATE_MS)
      Dedup.aiTwin(p, channel, at, near)?.let { store.get(added)?.let { into -> fold(it, into) } }
      runCatching { onNewTxn(added, itemId) }   // a replaced AI transaction's suggestion went with it (deleteTxn), so this one is checked afresh
      added
    }
    replaced?.let { r ->
      val target = store.get(id) ?: return id
      if (r.category != null) {
        if (target.category == null) store.setAiDetails(id, r.category, r.label)
        if (r.categorySet && !(r.byRule && target.categorySet)) store.setCategory(id, r.category, r.byRule, r.ruleWords)   // the owner's choice wins over a category the target already has
      }
      if (r.asked) store.setAsked(id)
      if (r.own && !target.own && !target.ownSet) store.setOwn(id, true, false, target.pairId)
      // The receipt goes with the payment that took its place, unless that one has its own link or can no longer be linked (money in, own transfer).
      link?.let { l -> if (store.receiptLink(id) == null && LinkReceipt.linkable(store.get(id))) store.putReceiptLink(l.copy(txnId = id)) }
    }
    whatFor.sort(id)   // last, so a hand choice that moved over stays and MoneySuggestions saw the payment as before
    return id
  }

  // Alfalah texts one transfer twice on one channel: nameless "Debited from", then "sent to <name> ... Tx ID"; Dedup keeps same-channel texts apart on purpose.
  // shortcut: a genuine nameless debit within 2 minutes of a named one (same amount, account) merges too; tighten if that shows up.
  private fun completes(p: Parsed, at: Long, candidates: List<Txn>): Long? {
    val bare = p.counterparty == null && p.txId == null
    return candidates
      .filter {
        val itBare = it.counterparty == null && it.txId == null
        it.direction == p.direction && it.amountMinor == p.amountMinor && it.currency == p.currency && it.account == p.account &&
          abs(at - it.at) <= Dedup.COMPLETE_WINDOW_MS && bare != itBare && (itBare || store.sourceCount(it.id) == 1) &&
          !(p.txId != null && it.txId != null && p.txId != it.txId)
      }
      .minWithOrNull(compareBy<Txn>({ abs(at - it.at) }, { it.id }))
      ?.id
  }

  // Only pattern transactions pair: an AI-only one is a model's reading of a message, never proof that money moved between accounts.
  private fun pair(id: Long, p: Parsed, at: Long) {
    val w = OwnTransfer.PAIR_WINDOW_MS
    val opposite = if (p.direction == Direction.IN) Direction.OUT else Direction.IN
    val other = store.near(opposite, p.amountMinor, p.currency, at - w, at + w)
      .filter { it.account != p.account && it.pairId == null && !it.ownSet && !it.byAi }
      .minWithOrNull(compareBy<Txn>({ abs(at - it.at) }, { it.id })) ?: return
    val pairId = minOf(id, other.id)
    store.setOwn(id, true, false, pairId)
    store.setOwn(other.id, true, false, pairId)
  }

  /** The owner's name changed from `oldName`: only a transaction whose name match changed is re-labelled, so an AI own mark the name never decided stays. Paired and hand-set ones keep their answer. */
  fun ownerNameChanged(oldName: String?) {
    val name = ownerName()
    for (t in store.undecided()) {
      val own = OwnTransfer.nameMatches(t.counterparty, name)
      if (own != OwnTransfer.nameMatches(t.counterparty, oldName) && own != t.own) store.setOwn(t.id, own, false, null)
    }
  }

  /**
   * R28. An item that already made a transaction only gives it a category and a clean name: pattern numbers stand.
   * Otherwise the AI's transaction goes through Dedup like a pattern source, flagged byAi. It never un-owns a transaction, never
   * touches one the owner decided, and never pairs (a message cannot pair itself with real money by asking).
   * [late]: a reading kept aside for a while (a stock sender the owner stopped). On a payment that is there it only fills what is empty.
   */
  fun onAi(itemId: Long, money: AiMoney, channel: Channel, at: Long, late: Boolean = false): Long? {
    if (store.sourceBlocked(itemId)) return null
    val existing = store.txnOfItem(itemId)
    if (existing != null) {
      details(existing, money, late)
      return existing
    }
    val p = parsed(money)
    val hit = sameAs(p, channel, at)
    if (hit != null) {
      store.addSource(hit, itemId, channel, null, at)
      money.counterparty?.let { store.setCounterpartyIfNull(hit, it) }
      details(hit, money, late)
      return hit
    }
    val id = store.add(p, at, money.own || OwnTransfer.nameMatches(money.counterparty, ownerName()), byAi = true)
    store.addSource(id, itemId, channel, null, at)
    store.setAiDetails(id, money.category, money.counterparty)
    runCatching { onNewTxn(id, itemId) }
    whatFor.sort(id)
    return id
  }

  // The prompt lists the known accounts; an account the model made up must not become a new one.
  private fun parsed(money: AiMoney): Parsed {
    val account = store.accounts().firstOrNull { it.equals(money.account, ignoreCase = true) } ?: OTHER_ACCOUNT
    return Parsed(money.direction, money.amountMinor, money.currency, account, money.counterparty, null)
  }

  /** The payment that is there already for what the AI read in this message. */
  private fun sameAs(p: Parsed, channel: Channel, at: Long): Long? {
    val w = Dedup.MERGE_WINDOW_MS
    return Dedup.match(p, channel, at, store.near(p.direction, p.amountMinor, p.currency, at - w, at + w), null)
      ?: Dedup.lateWindow(setOf(channel), at).let { r -> Dedup.aiMatch(p, channel, at, store.near(p.direction, p.amountMinor, p.currency, r.first, r.last)) }
  }

  private fun details(txnId: Long, money: AiMoney, late: Boolean) {
    val before = store.get(txnId)?.takeIf { late }
    store.setAiDetails(txnId, before?.category ?: money.category, money.counterparty.takeIf { before?.label == null })
    val t = store.get(txnId) ?: return
    if (money.own && !t.own && !t.ownSet) store.setOwn(txnId, true, false, t.pairId)
    whatFor.sort(txnId)
  }

  fun addChannel(itemId: Long, channel: Channel) = store.addChannel(itemId, channel)

  /**
   * One pass over saved data, run when the backfill finishes a pattern version. A transaction the AI made, or one that only an email
   * made, that copies a bank transaction (same bank reference at any time, else same money in Dedup.lateWindow) is folded into it:
   * its sources, reference, name, category and receipt move over and it goes. Hand-decided own marks and pairs are left alone.
   * Names an older pattern saved with "Raast ID", and placeholder clean names ("Others"), are cleaned on the way. Returns how many went.
   */
  fun repairDuplicates(): Int {
    var merged = 0
    for (seen in store.all()) {
      val t = store.get(seen.id) ?: continue
      t.counterparty?.let { c -> BankParser.cleanName(c)?.takeIf { it != c }?.let { store.setCounterparty(t.id, it) } }
      if (PlaceholderName.matches(t.label)) store.setOwnerLabel(t.id, null)   // an AI "Others" or "Bank Alfalah" hid the bank's own name
      val emailOnly = !t.byAi && t.channels.isNotEmpty() && t.channels.all { it in Dedup.EMAIL_CHANNELS }
      if (t.ownSet || t.pairId != null || !(t.byAi || emailOnly)) continue
      val into = twinOf(t) ?: continue
      fold(t, into)
      whatFor.sort(into.id)
      merged++
    }
    return merged
  }

  private fun twinOf(t: Txn): Txn? {
    t.txId?.let { ref ->
      store.near(t.direction, t.amountMinor, t.currency, t.at - REF_WINDOW_MS, t.at + REF_WINDOW_MS).firstOrNull { it.id != t.id && it.txId == ref }?.let { return it }
    }
    val window = Dedup.lateWindow(t.channels, t.at)
    return store.near(t.direction, t.amountMinor, t.currency, window.first, window.last)
      .filter {
        it.id != t.id && !it.byAi && Dedup.channelsFit(t.channels, it.channels, t.byAi && it.account == t.account, abs(t.at - it.at)) &&
          Dedup.sameParty(t.account, t.counterparty, it.account, it.counterparty) && !(t.txId != null && it.txId != null && t.txId != it.txId)
      }
      .minWithOrNull(compareBy<Txn>({ abs(t.at - it.at) }, { it.id }))
  }

  private fun fold(t: Txn, into: Txn) {
    val link = store.receiptLink(t.id)
    store.moveSources(t.id, into.id)
    t.txId?.let { store.setTxIdIfNull(into.id, it) }
    t.counterparty?.let { store.setCounterpartyIfNull(into.id, it) }
    if (t.category != null) {
      if (into.category == null) store.setAiDetails(into.id, t.category, t.label?.takeUnless(PlaceholderName::matches))
      if (t.categorySet && (!into.categorySet || (into.byRule && !t.byRule))) store.setCategory(into.id, t.category, t.byRule, t.ruleWords)
    }
    if (t.asked) store.setAsked(into.id)
    if (into.byAi && !t.byAi) store.clearByAi(into.id)
    link?.let { l -> if (store.receiptLink(into.id) == null && LinkReceipt.linkable(store.get(into.id))) store.putReceiptLink(l.copy(txnId = into.id)) }
    store.deleteTxn(t.id)
  }

  /** The owner's edit of a transaction's clean name. A later AI reading of another source may still change it. */
  fun editLabel(txnId: Long, label: String?): Boolean {
    val before = store.get(txnId) ?: return false
    store.setOwnerLabel(txnId, label)
    whatFor.renamed(before)
    return true
  }

  /**
   * The owner deleted a transaction. Its sources are blocked first (no backfill or AI result brings it back), and a reading of it kept aside from a
   * stock sender's message is forgotten, or Stop would bring it back. The other side of an
   * own-transfer pair stays an own transfer but is unpaired and counts as hand-decided, so a name change cannot flip it.
   */
  fun deleteByOwner(txnId: Long): Boolean {
    val txn = store.get(txnId) ?: return false
    txn.pairId?.let(store::paired)?.filter { it.id != txnId }?.forEach { store.setOwn(it.id, it.own, true, null) }
    store.heldLike(txn).filter { store.txnOfItem(it.itemId) == txnId || sameAs(parsed(it.money), it.channel, it.at) == txnId }.forEach { store.dropHeld(it.itemId) }
    store.blockSources(txnId)
    store.deleteTxn(txnId)
    return true
  }

  fun setOwnTransfer(txnId: Long, own: Boolean) {
    val txn = store.get(txnId) ?: return
    if (own) {
      store.setOwn(txnId, true, true, txn.pairId)
      return
    }
    val sides = txn.pairId?.let(store::paired).orEmpty().map { it.id }.toSet() + txnId
    sides.forEach {
      store.setOwn(it, false, true, null)
      whatFor.sort(it, byOwner = true)
    }
  }
}
