import { requireNativeModule } from 'expo';
import type { Kind, State, SuggestionRow } from '@apps-hub/autopilot-contract';

export interface Status {
  accessGranted: boolean;
  listenerConnected: boolean;
  lastCaptureAt: number | null;
  batteryUnrestricted: boolean;
  storeError: string | null;
  smsGranted: boolean;
}

export type AiKind = 'money' | 'message' | 'delivery' | 'bill' | 'reminder' | 'promotion' | 'account_alert' | 'other';

export interface AiInfo {
  kind: AiKind;
  summary: string;
  importance: 'high' | 'normal' | 'low';
  tags: string[];
}

export interface Item {
  id: number;
  pkg: string;
  appLabel: string;
  sender: string | null;
  senderKey: string | null;
  displayName: string | null;
  conversation: string | null;
  conversationKey: string | null;
  title: string | null;
  text: string;
  postedAt: number;
  deletedBySender: boolean;
  // The full email when it merged into this notification; text stays as captured.
  emailText: string | null;
  // What the AI made of it; null until it has been read. The original text is never changed.
  ai: AiInfo | null;
  mediaCount: number;
  // An SMS from an ordinary phone number that local rules read as a likely scam (no AI): it names a bank or wallet, or threatens a block, with a link,
  // or promises BISP or Benazir aid or a prize and asks for a link, a call, a claim or a fee.
  scam: 'brand' | 'threat' | 'prize' | null;
}

export interface MediaInfo {
  id: number;
  kind: 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'other';
  mime: string;
  size: number;
}

export interface MediaStats {
  saved: number;
  bytes: number;
  unreadable: number;
  tooBig: number;
  lastMime: string | null;
}

export interface Todo {
  id: number;
  // The message the AI found it in; 0 for one the owner added by hand.
  itemId: number;
  text: string;
  dueAt: number | null;
  done: boolean;
}

export type ItemFilter =
  | { kind: 'all' }
  | { kind: 'app'; pkg: string }
  // Several packages that share one label (the merged rows of All apps).
  | { kind: 'apps'; pkgs: string[] }
  | { kind: 'conversation'; key: string }
  // One contact of one app: its chat, else its sender (the key a ContactRow carries).
  | { kind: 'contact'; pkg: string; key: string }
  | { kind: 'sender'; name: string }
  // Security alerts not marked done.
  | { kind: 'alerts' }
  | { kind: 'search'; query: string };

export interface ConversationRow {
  key: string;
  pkg: string;
  appLabel: string;
  name: string;
  lastText: string;
  lastAt: number;
  today: number;
}

export interface AppRow {
  label: string;
  // Newest first; more than one when same-label apps are merged (never for a contact app).
  pkgs: string[];
  lastAt: number;
  today: number;
  // SMS, Gmail, Teams and chat apps open a contact list; the rest open one list.
  byContact: boolean;
}

// One contact of one app, newest first.
export interface ContactRow {
  key: string;
  name: string;
  lastText: string;
  lastAt: number;
  today: number;
}

export interface HomeSummary {
  conversations: ConversationRow[];
  // Chat-like apps (byContact) with items of non-promotional contacts only; never capped.
  inbox: AppRow[];
  // Any visible item exists at all, in any app.
  hasItems: boolean;
  // High importance and not out of date (ItemSql.STILL_IMPORTANT), at most 8. Security alerts come first, at most 4 of them, and stay until markHandled.
  important: Item[];
  // Security alerts not marked done that did not fit in `important`; the filter { kind: 'alerts' } lists them all.
  olderAlerts: number;
  // Not done, due from the start of today (or undated, from the last 3 days), soonest first, at most 5.
  comingUp: Todo[];
}

export interface AppSetting {
  pkg: string;
  label: string;
  record: boolean;
  keepDays: number | null;
  // Only SMS and email apps are sent to the AI by default; any other app goes only for chats the owner picked in Autopilot.
  aiEligible: boolean;
}

export interface SenderName {
  senderKey: string;
  sender: string;
  name: string;
}

export interface Txn {
  id: number;
  direction: 'in' | 'out';
  amount: number; // minor units
  currency: string;
  account: string;
  counterparty: string | null;
  txId: string | null;
  at: number;
  own: boolean;
  paired: boolean;
  itemIds: number[];
  category: string | null;
  // True when the owner chose the category; no AI path overwrites it.
  categorySet: boolean;
  // True when one of the owner's rules chose it (categorySet is true too).
  byRule: boolean;
  // A clean name for the other side, set by the AI.
  label: string | null;
  // Found only by the AI (no bank pattern matched); counted in the totals.
  byAi: boolean;
}

export interface AccountTotal {
  account: string;
  currency: string;
  moneyIn: number;
  moneyOut: number;
  count: number;
}

// Own transfers are left out.
export interface MoneySummary {
  accounts: AccountTotal[];
  categories: CategoryTotal[];
  // Money out nobody has sorted yet, one per currency; none when everything has a category.
  unsorted: { currency: string; total: number; count: number }[];
  // Every person or shop, money in and out; own transfers are one row (own true, name null). name null otherwise = Unknown.
  parties: PartyTotal[];
}

export interface PartyTotal {
  name: string | null;
  own: boolean;
  currency: string;
  moneyIn: number;
  moneyOut: number;
  count: number;
}

// "Always this category": for one name, or for words in the bank's message or the name. pattern is how it is kept, name how it is shown.
export interface CategoryRule {
  kind: 'name' | 'words';
  pattern: string;
  direction: 'in' | 'out';
  category: string;
  name: string;
  // Payments it has sorted.
  sorted: number;
}

// Saved payments a rule is about, and how many of them would change category. A payment sorted by hand never does.
export interface RuleReach {
  found: number;
  moves: number;
}

// Something a message about the owner's stocks says happened. Every number is one the message holds (quantity and price as plain decimals, amount in minor
// units); null = the message does not give it. Facts only.
export interface StockEvent {
  id: number;
  itemId: number;
  kind: 'buy' | 'sell' | 'dividend' | 'cash_in' | 'cash_out';
  name: string | null;
  quantity: string | null;
  price: string | null;
  amount: number | null;
  currency: string;
  at: number;
  sender: string | null;
}

export interface StockSender {
  key: string;
  marked: boolean;
  // Payments only the AI made, only from its messages, that count in the money totals.
  payments: number;
  // What was read from its messages.
  entries: number;
  // Payments that left the totals when it was marked and are still out.
  taken: number;
  // Messages since in which the AI read money that was kept out of the ledger; unmarkStockSender counts it.
  held: number;
}

export interface StocksMonth {
  events: StockEvent[];
  // Messages that held something the AI could not name with numbers from the message, or that could not be read.
  unsure: { itemId: number; at: number; sender: string | null }[];
  senders: (StockSender & { name: string })[];
}

// "What was this for?": a payment to a person from the last week that has no purpose yet. choices are the buttons in order, the category used last for them first.
export interface MoneyQuestion {
  txnId: number;
  name: string;
  account: string;
  amount: number; // minor units
  currency: string;
  at: number;
  choices: string[];
}

// Money out only; own transfers are left out.
export interface CategoryTotal {
  category: string;
  currency: string;
  total: number;
  count: number;
}

// A payee paid at a regular interval (F18), worked out on the phone from the ledger. amount is the usual payment in minor units;
// day is the usual day of the month (monthly) or ISO day of the week, 1 = Monday (weekly); next (YYYY-MM-DD) is only a likely date.
export interface Repeat {
  name: string;
  currency: string;
  cadence: 'monthly' | 'weekly';
  amount: number;
  day: number;
  next: string;
  count: number;
  lastAt: number;
}

// this month, this month and the two before, since 1 January, or everything.
export type ExportRange = 'month' | 'three_months' | 'year' | 'all';

export type ReportKind = 'weekly' | 'monthly';

export interface ReportRow {
  id: number;
  kind: ReportKind;
  periodStart: number;
  periodEnd: number;
  // The week so far, made by hand; replaced by the real report when due.
  partial: boolean;
  createdAt: number;
  // ready: the numbers are there. waiting and failed: rows an older version could not make; Inflow makes their numbers at its next run.
  status: 'ready' | 'waiting' | 'failed';
  // On a ready report: why the AI's notes are missing, null when nothing is missing.
  message: string | null;
  // The notification line; null until ready.
  headline: string | null;
}

// Amounts are minor units, dates are YYYY-MM-DD local, share and change are percent numbers (change null = nothing to compare).
export interface ReportCurrency {
  currency: string;
  totals: { in: number; out: number; net: number; count: number };
  own: { in: number; out: number; transfers: { from: string; to: string; amount: number; date: string }[] };
  categories: { name: string; direction: 'in' | 'out'; amount: number; count: number; share: number; change: number | null }[];
  parties: { name: string; in: number; out: number; count: number }[];
  accounts: { name: string; in: number; out: number; count: number }[];
  daily: { date: string; out: number }[];
  largest: { date: string; name: string; amount: number; category: string }[];
  fees: { amount: number; count: number };
  cash: { amount: number; count: number };
}

export interface ReportData {
  currencies: ReportCurrency[];
  // Sentences from the AI; empty when AI was off (a numbers-only report). Since P26 every number comes from the ledger, not the model.
  insights: string[];
}

export interface AiStatus {
  capUsd: number | null; // null = no limit
  spentTodayUsd: number;
  queued: number;
  lastRunAt: number | null;
  error: string | null;
  on: boolean;
}

// One question of Ask AI's chat. answer and error are both null while it waits. from, to, items and txns: what the answer was made from.
export interface AskTurn {
  id: number;
  question: string;
  answer: string | null;
  error: string | null;
  from: number;
  to: number;
  items: number;
  txns: number;
}

export interface GmailStatus {
  address: string | null;
  lastSyncAt: number | null;
  error: string | null;
  // Download emails from these senders (address or name substring, lowercase).
  senders: string[];
  // Emails that failed to download on the first try and on the 3 syncs after it, since Gmail was connected.
  unreadable: number;
}

// What Autopilot may do, as Kotlin stores it (AutopilotSettings.toJson). Amounts are minor units (x100).
export interface AutopilotSettings {
  // The kinds of suggestion switched on.
  kinds: Kind[];
  // Money surprise: a debit is a surprise at multiple x the category median and at least minMinor, or at least hugeMinor on its own.
  multiple: number;
  minMinor: number;
  hugeMinor: number;
  // The chats picked for Autopilot, each as "pkg|conversationKey" (PickableChat.id).
  pickedChats: string[];
  // The apps Deputy may look in (package names); empty = the phone's contacts, maps, calendar and photos apps.
  lookIn: string[];
  bankApp: string | null;
  alarmBefore: boolean;
}

// A money-out that may have paid a waiting bill: same amount, within 7 days of its due date, not an own transfer. A prompt only.
export interface PaidHint {
  suggestionId: number;
  txnId: number;
  amountMinor: number;
  currency: string;
  at: number;
}

export interface PickableChat {
  // "pkg|conversationKey": the form AutopilotSettings.pickedChats holds.
  id: string;
  name: string;
  app: string;
}

// One local day from Health Connect; null = no data for that metric. hrLow is the lowest 5-minute average with at least 2 readings, not a medical measure.
export interface HealthDay {
  day: string; // YYYY-MM-DD
  steps: number | null;
  sleepMinutes: number | null;
  hrAvg: number | null;
  hrLow: number | null;
}

export interface HealthStatus {
  // missing: Health Connect is not on the phone; update: it needs an update first.
  availability: 'available' | 'missing' | 'update';
  steps: boolean;
  sleep: boolean;
  heartRate: boolean;
}

// Times are "HH:MM" local wall time, days ISO weekdays (Monday 1 to Sunday 7), dates YYYY-MM-DD. A stopped medicine (active false) keeps its history and has no new doses.
export interface Medicine {
  id: number;
  name: string;
  dose: string;
  times: string[];
  days: number[];
  startDay: string;
  endDay: string | null;
  active: boolean;
  createdAt: number;
}

// id null creates a new medicine.
export interface MedicineInput {
  id: number | null;
  name: string;
  dose: string;
  times: string[];
  days: number[];
  startDay: string;
  endDay: string | null;
}

// pending: due and still open to mark; upcoming: not due yet. A dose is open until 4 hours after it is due or the medicine's next dose (windowEnd).
export type DoseStatus = 'taken' | 'skipped' | 'missed' | 'pending' | 'upcoming';

export interface DoseRow {
  medicineId: number;
  dueAt: number;
  windowEnd: number;
  status: DoseStatus;
  markedAt: number | null; // null until marked
}

// Counts only. percent = taken / (taken + skipped + missed), null when nothing counted yet; streak in days. medicineId null = all medicines.
export interface AdherenceRow {
  medicineId: number | null;
  taken: number;
  skipped: number;
  missed: number;
  percent: number | null;
  streak: number;
}

export interface AdherenceReport {
  period: 'week' | 'month';
  fromDay: string;
  toDay: string;
  all: AdherenceRow;
  medicines: AdherenceRow[];
}

export type JournalTag = 'headache' | 'tired' | 'stomach ache' | 'cough' | 'pain' | 'anxious' | 'low mood' | 'poor sleep' | 'dizzy' | 'nausea';

export interface JournalEntry {
  id: number;
  at: number;
  mood: number; // 1 to 5
  tags: JournalTag[];
  note: string; // at most 2000 characters
}

// id null creates a new entry.
export interface JournalInput {
  id: number | null;
  at: number;
  mood: number;
  tags: JournalTag[];
  note: string;
}

export interface DoctorInclude {
  steps: boolean;
  sleep: boolean;
  heartRate: boolean;
  medicines: boolean;
  journal: boolean;
}

// text is exactly what doctorSummarize sends; error (plain words) when the range or the choice is not valid, then text and hash are null.
export interface DoctorPreview {
  text: string | null;
  hash: string | null;
  chars: number;
  error: string | null;
}

export interface DoctorSummary {
  summary: string | null;
  error: string | null;
}

/** Whether Jarvis may read the totals and dates, and whether AI hub asks for the fingerprint first. */
export type JarvisChoice = 'off' | 'fingerprint' | 'without';

/** InflowPlace in the Kotlin module. */
export type OpenPlace = 'todos' | 'add-todo' | 'money' | 'search' | 'medicines';

export interface InflowCoreApi {
  getStatus(): Status;
  openNotificationAccess(): void;
  openAppInfo(): void;
  openBatterySettings(): void;
  reconnect(): void;
  authenticate(): Promise<{ ok: boolean; message: string | null }>;
  home(startOfDay: number): HomeSummary;
  // Every app, newest first; same-label apps that are not contact apps are merged.
  apps(startOfDay: number): AppRow[];
  // Newest first; before and beforeId are the postedAt and id of the last item shown, null for the first page.
  listItems(filter: ItemFilter, before: number | null, limit: number, beforeId: number | null): Item[];
  listApps(): AppSetting[];
  setRecord(pkg: string, record: boolean, deleteSaved: boolean): void;
  setKeep(pkg: string, days: number | null): void;
  renameSender(senderKey: string, name: string | null): void;
  listSenderNames(): SenderName[];
  // Inbox rows newer than the last import; the first call imports everything.
  importSms(): Promise<{ imported: number }>;
  // at >= from and at < to.
  money(from: number, to: number): MoneySummary;
  // Newest first, paged like listItems.
  listTxns(account: string | null, before: number | null, limit: number, beforeId: number | null): Txn[];
  // Money > All's search, every month: each word must match the name, account, category, currency or amount ("8000", "8,000.50"). Newest first, paged like listTxns; blank lists all.
  searchTxns(query: string, before: number | null, limit: number, beforeId: number | null): Txn[];
  setOwnTransfer(txnId: number, own: boolean): void;
  // Paged on the lastAt and key of the last row shown, null for the first page. promo false = the main list, true = the Promotions list only.
  contacts(pkg: string, startOfDay: number, before: number | null, beforeKey: string | null, limit: number, promo: boolean): ContactRow[];
  // The senders of this app that are folded into Promotions.
  promotions(pkg: string): { senders: number; lastAt: number | null };
  // null = the item is not an SMS item or is gone; otherwise whether its sender is in Promotions now.
  smsPromotion(itemId: number): boolean | null;
  // The owner's choice for one sender (key = item.conversationKey ?? item.senderKey); it wins over the automatic rule.
  setPromotion(key: string, promotional: boolean): void;
  // All time, per currency. own true = transfers between the owner's accounts (name ignored).
  partyTotals(name: string | null, own: boolean): { currency: string; moneyIn: number; moneyOut: number; count: number }[];
  // Payees paid monthly or weekly (at least 3 times, amounts within 15%), soonest next date first; own transfers left out.
  repeats(): Repeat[];
  // Newest first, paged like listTxns.
  listPartyTxns(name: string | null, own: boolean, before: number | null, limit: number, beforeId: number | null): Txn[];
  // The payments behind one "Where it went" row, at >= from and at < to; category null = not sorted yet. Newest first, paged like listTxns.
  listCategoryTxns(category: string | null, currency: string, from: number, to: number, before: number | null, limit: number, beforeId: number | null): Txn[];
  // null when the keep-for period removed the item.
  getItem(id: number): Item | null;
  // Removes the message with its AI result, to-dos and media; a later SMS or email import does not bring it back. False when it was already gone.
  deleteItem(id: number): boolean;
  // deleteItem for every message of one conversation (ConversationRow.key or Item.conversationKey). Returns how many were deleted.
  deleteConversation(key: string): number;
  // The owner's clean name for a transaction; null or blank clears it. Returns the error copy, or null once saved. The category is set with setCategory.
  setTxnLabel(txnId: number, label: string | null): string | null;
  // Removes the transaction; the messages it came from stay and are not read into a transaction again. False when it was already gone.
  deleteTxn(txnId: number): boolean;
  // I12: the Nexus receipt the owner linked to this payment (LINK_RECEIPT, saved only on the Link tap in Inflow's own screen), or null.
  receiptLink(txnId: number): { nexusItem: string; linkedAt: number } | null;
  // The owner's "Remove link". False when there was none.
  removeReceiptLink(txnId: number): boolean;
  // "Receipt in Nexus": opens the linked receipt in Nexus by an explicit intent after the signature check. 'missing' = Nexus is not on this phone or not signed like Inflow (nothing opened), 'none' = no link.
  openNexusReceipt(txnId: number): 'opened' | 'missing' | 'none';
  getOwnerName(): string | null;
  // Blank or null clears it.
  setOwnerName(name: string | null): void;
  gmailStatus(): GmailStatus;
  // Tests the sign-in, then saves it; seeds senders when the list is empty and starts a sync. The password never comes back to JS.
  connectGmail(address: string, appPassword: string): Promise<{ ok: boolean; message: string | null }>;
  // Forgets the address and password; keeps senders and saved emails.
  disconnectGmail(): void;
  // Trimmed and lowercased; blank is ignored.
  addGmailSender(query: string): void;
  // Keeps emails already saved.
  removeGmailSender(query: string): void;
  // Sends onCaptured when it imported anything.
  syncGmail(): Promise<{ imported: number }>;
  aiStatus(): AiStatus;
  // AI is the owner's opt-in: the first time it goes on, Inflow starts sending what it saves from then on.
  setAiOn(on: boolean): void;
  // The buttons under the AI hub notices. False: that app is not installed or is not ours.
  openStore(): boolean;
  openAiHub(): boolean;
  // Returns the error copy for a limit outside 0.01 to 100, or null once saved.
  setAiCap(usd: number | null): string | null;
  sendAiNow(): Promise<{ sent: number; saved: number; stoppedByCap: boolean; error: string | null }>;
  setAiBlocked(blockKey: string, blocked: boolean): void;
  listAiBlocks(): string[];
  setTodoDone(id: number, done: boolean): void;
  // Done with an item of Home's Important: it stays saved but leaves that list.
  markHandled(itemId: number): void;
  // Done ones last when includeDone; the owner's own to-dos have itemId 0.
  listTodos(includeDone: boolean): Todo[];
  // Add and edit return the error copy for blank text, or null once saved. dueAt null = no date.
  addTodo(text: string, dueAt: number | null): string | null;
  updateTodo(id: number, text: string, dueAt: number | null): string | null;
  deleteTodo(id: number): void;
  // Ask AI's one chat, oldest first. It lives in memory only, until newAskChat or Inflow closes. Empty while Inflow is locked: from lockAskChat until
  // authenticate succeeds. ask adds a question and ends when its answer is in the chat; it does nothing while locked or while another question waits.
  askChat(): AskTurn[];
  ask(question: string): Promise<void>;
  newAskChat(): void;
  lockAskChat(): void;
  mediaFor(itemId: number): MediaInfo[];
  // Base64 of the decrypted bytes; only for images and stickers up to 8 MB, otherwise it throws.
  readMedia(mediaId: number): string;
  // Decrypts to a temporary file and opens it in another app.
  openMedia(mediaId: number): void;
  mediaStats(): MediaStats;
  galleryBetween(fromMs: number, toMs: number): Array<{ uri: string; takenAt: number }>;
  attachReceipt(itemId: number, uri: string): void;
  categories(): { out: string[]; in: string[] };
  // null = back to the category of a rule that fits it (ruleOn), else to the AI's choice.
  setCategory(txnId: number, category: string | null): void;
  // At most three, newest first; empty when there is nothing to ask. A payment that was answered or put away never comes back.
  moneyQuestions(): MoneyQuestion[];
  // The owner's answer: the payment's category, as setCategory. Returns how many older payments to that person a Yes sorts too.
  answerMoneyQuestion(txnId: number, category: string): number;
  // "Yes": this payment's category becomes its person's. Their next payments get it by themselves and are not sent to the AI for one; so do their
  // older ones that nobody sorted (no category, or only the AI's "Sent to people"). One the owner sorted by hand is never changed.
  // older is the number shown before the Yes. Null once saved; when it is no longer true nothing changes and the new number comes back to be shown.
  rememberPerson(txnId: number, older: number): number | null;
  // Newest first. They stay on the phone; the categories they give go where every category goes (Ask AI, reports, CSV).
  categoryRules(): CategoryRule[];
  // The categories Inflow always uses for payments to and money from the name shown (any upper or lower case); null for a name that can be anybody's.
  nameRules(name: string): { out: string | null; in: string | null } | null;
  // The category this payment gets back from a rule when the owner takes their own pick back, or null.
  ruleOn(txnId: number): string | null;
  // text: the name as shown, or the words as typed. error: why it cannot be a rule, in plain words.
  ruleReach(kind: 'name' | 'words', text: string, direction: 'in' | 'out', category: string): RuleReach & { error: string | null };
  // Makes the rule, or changes its category. older = the number of moves shown and wanted, null = only from now on. Null once saved; when the number is
  // no longer true nothing changes and the new one comes back to be shown.
  saveRule(kind: 'name' | 'words', text: string, direction: 'in' | 'out', category: string, older: number | null): number | null;
  // The payments it sorted stay as they are.
  deleteRule(kind: 'name' | 'words', pattern: string, direction: 'in' | 'out'): void;
  // For a message's sheet; null when it is no SMS or email or has no sender. whole false: only Gmail's notification of an email is here, which is not read.
  // maxChars: how much of each message goes to the AI to be read for stocks; usualChars: how much of any other does.
  stockSender(itemId: number): (StockSender & { whole: boolean; maxChars: number; usualChars: number }) | null;
  // The owner says this sender writes about their stocks: its messages are read for trades by the AI (like any SMS or email, kept senders never) and
  // its money no longer comes into the ledger from the AI. takeOut = the number of payments shown and wanted out of the totals, null leaves them in.
  // Null once saved; when the number is no longer true nothing changes and the new one comes back.
  markStockSender(key: string, takeOut: number | null): number | null;
  // Deletes what was read from its messages, puts the payments back in the totals and counts what was held; the messages stay and nothing goes to the AI again.
  unmarkStockSender(key: string): void;
  // at >= from and at < to, by the message's time, newest first.
  stocks(from: number, to: number): StocksMonth;
  // "Not now".
  putAwayMoneyQuestion(txnId: number): void;
  // Newest period first.
  listReports(): ReportRow[];
  getReport(id: number): { row: ReportRow; data: ReportData | null } | null;
  // Weekly, partial, the week so far.
  // ok: the report is there; when the AI's notes are missing its row's message says why.
  makeReportNow(): Promise<{ ok: boolean; message: string | null }>;
  retryReport(id: number): Promise<{ ok: boolean; message: string | null }>;
  notificationsAllowed(): boolean;
  askNotifications(): Promise<boolean>;
  // The report id from a tapped notification, cleared once read.
  takeOpenReport(): number | null;
  // The part of Inflow a tap on the home-screen widget asked for, cleared once read.
  takeOpenPlace(): OpenPlace | null;
  // Newest first, at most limit (200 at most); expired suggestions are swept first.
  suggestions(states: State[], limit: number): SuggestionRow[];
  // The owner's Run: the text to tell them when it could not start, null once it did.
  runSuggestion(id: number): string | null;
  skipSuggestion(id: number): void;
  // "Looks paid?": at most one hint per waiting bill. Nothing is closed until the owner taps Done.
  looksPaid(): PaidHint[];
  // The owner's Done on a waiting bill: the existing done move. false = it was not a waiting bill, nothing moved.
  doneSuggestion(id: number): boolean;
  // Not yet: that one transaction is not offered for that bill again. Ignored for an id that is not a waiting bill.
  notYetPaid(suggestionId: number, txnId: number): void;
  // Pay with Deputy (Android; Inflow has no iOS build): hands a waiting bill to Deputy's draft screen. 'handed_over' = it is in Deputy's draft, 'cancelled' = the owner backed out, 'unavailable' = Deputy is not on this phone or is not the Deputy with our signature. Rejects with BILL_GONE when the bill is no longer waiting.
  proposeToDeputy(suggestionId: number): Promise<'handed_over' | 'cancelled' | 'unavailable'>;
  autopilotSettings(): AutopilotSettings;
  // Bad values fall back to their defaults; a picked chat without a "|" is dropped.
  setAutopilotSettings(settings: AutopilotSettings): void;
  // Chats of messaging apps (not SMS or email, which already reach the AI), newest first, at most 200.
  pickableChats(): PickableChat[];
  healthStatus(): Promise<HealthStatus>;
  // Opens Health Connect's own screen; true when steps, sleep and heart rate are all allowed afterwards.
  requestHealthPermissions(): Promise<boolean>;
  // Reads the last `days` local days (clamped to 1..90; 30 is the usual) and replaces them in the store. days in the result = rows saved.
  refreshHealth(days: number): Promise<{ ok: boolean; message: string | null; days: number }>;
  // fromDay <= day <= toDay (YYYY-MM-DD), oldest first; days without data have no row.
  healthDays(fromDay: string, toDay: string): HealthDay[];
  // Stopped medicines last.
  medicines(): Medicine[];
  // Returns the problem in plain words, or null once saved. Works without the notification permission.
  saveMedicine(m: MedicineInput): string | null;
  stopMedicine(id: number): void;
  // Also deletes its dose history.
  deleteMedicine(id: number): void;
  // fromDay <= day <= toDay (at most a year), oldest first: every logged dose plus the scheduled ones not logged yet.
  dosesBetween(fromDay: string, toDay: string): DoseRow[];
  // Also later, as a correction (a missed dose can become taken); up to an hour before it is due. Returns the problem in plain words, or null once saved.
  markDose(medicineId: number, dueAt: number, status: 'taken' | 'skipped'): string | null;
  // week = the last 7 days, month = the last 30, today included.
  adherence(period: 'week' | 'month'): AdherenceReport;
  // False when notifications (askNotifications asks) or the medicine reminders channel are off.
  medicineRemindersAllowed(): boolean;
  // Newest first, at < beforeAt (null for the first page), at most limit (200 at most).
  journalList(beforeAt: number | null, limit: number): JournalEntry[];
  // Returns the problem in plain words, or null once saved.
  saveJournal(entry: JournalInput): string | null;
  deleteJournal(id: number): void;
  doctorPreview(fromDay: string, toDay: string, include: DoctorInclude): Promise<DoctorPreview>;
  // R12: refuses (error) when the data no longer hashes to the previewed hash. The summary is untrusted model text: show it as plain text only.
  doctorSummarize(fromDay: string, toDay: string, include: DoctorInclude, hash: string): Promise<DoctorSummary>;
  // false = the owner closed the file picker.
  saveDoctorPdf(summary: string, fromDay: string, toDay: string): Promise<boolean>;
  // P4: only on the owner's tap after the plain-text warning; opens the system file picker. null = the picker was closed, else how many rows were saved.
  exportMoneyCsv(range: ExportRange): Promise<number | null>;
  healthInAsk(): boolean;
  setHealthInAsk(on: boolean): void;
  healthInBriefing(): boolean;
  setHealthInBriefing(on: boolean): void;
  briefingShare(): boolean;
  setBriefingShare(on: boolean): void;
  // The 08:00 and 20:00 summary notification; off by default. Turning it on or off arms or cancels the alarm.
  digest(): boolean;
  setDigest(on: boolean): void;
  // Amounts and to-do titles on the home-screen widget; on until the owner hides them.
  widgetPrivate(): boolean;
  setWidgetPrivate(on: boolean): void;
  // Nexus alone may read messages (ask_items, ask_ids) and money out (debits) on this phone, each only while its switch is on; both off by default.
  nexusAsk(): boolean;
  setNexusAsk(on: boolean): void;
  nexusDebits(): boolean;
  setNexusDebits(on: boolean): void;
  // AI hub alone may read money totals, bills, meetings and dated to-dos, when the owner asks Jarvis; off by default.
  jarvisReads(): JarvisChoice;
  setJarvisReads(choice: JarvisChoice): void;
  addListener(event: 'onCaptured' | 'onSuggestions', listener: (e: { count: number }) => void): { remove(): void };
}

const InflowCore = requireNativeModule<InflowCoreApi>('InflowCore');

export const addCapturedListener = (cb: () => void): { remove(): void } => InflowCore.addListener('onCaptured', () => cb());

// count is the number of waiting suggestions.
export const addSuggestionsListener = (cb: () => void): { remove(): void } => InflowCore.addListener('onSuggestions', () => cb());

export { InflowCore };

export default InflowCore;
