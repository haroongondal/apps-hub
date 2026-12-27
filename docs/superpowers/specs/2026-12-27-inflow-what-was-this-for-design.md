# Inflow: "What was this for?"

Not approved, not built. Addition 1 of the 2026-12-27 review. Size: S.

## What it is for

"Sent to people" is one big number that explains nothing. The owner knows what each payment was for on the day, and later forgets.

## What the person sees and does

- **First screen:** Money, Overview. A group "What was this for?" with at most three payments to people from the last 7 days that have no
  answer: name, amount, day, and one row of buttons. No group when there is nothing to ask.
- **Main action:** one tap on a button. The category used last for that person comes first, then Food & dining, Family, Rent, Transport, and
  "More", which opens the full list the payment sheet already has.
- After the tap, one line: "Remember for Example Person?" with Yes and Just this once. Yes sorts that person's next payments by itself.
- The person's page shows "Always: Family" with Change and Stop.
- "Not now" puts a payment away for good. Nothing asks twice.

## What it builds on

- Categories and the owner's own choice: `core/Categories.kt`, `SqlLedgerStore.setCategory` (a choice the owner made is never overwritten).
- The person: `MoneyTotals.partyKey` (the same row as on the Money tab), `src/PartyScreen.tsx`, `src/TxnSheet.tsx`.
- New payments: `Ledger.onNewTxn`, where a remembered person's category is set before `TxnCategorize` asks the AI, which then skips it.
- Totals need no change: `MoneyTotals` and Ask AI (`core/AskMoney.kt`) read the category.

## Data kept, and where

One new table in the encrypted ledger (`InflowSchema`, next version): person key, category, date. One mark per payment put away. "Stop" removes
the rule. Never in the CSV export or in a share to another app.

## What leaves the phone

Nothing new. Payments to a remembered person no longer go to the AI for a category.

## What could go wrong

- One person, several reasons (a brother who is paid for rent and for lunch): "Just this once" is as easy as Yes, and a rule can be stopped.
- Two people with one name already share a row on the Money tab, so a rule would cover both. The question shows the account to help.
- Too many questions: three at most, only payments to people, only 7 days back.

## How it is tested

Pure Kotlin with the made-up month (`MadeUpMonth`): a rule sorts the next payment and never touches one the owner sorted; two spellings are one
person; stopping a rule leaves old payments as they are; the category total still equals the Money tab. The schema upgrade test. One real tap
on the phone.

## Left out

Free-text notes, tags, several categories for one payment, rules by amount, and shops (the AI already sorts those).

## Questions for the owner

1. Ask only on the Money screen (suggested), or also with a notification after a payment? That one would have to hide the name and amount.
2. When you say Yes, should older payments to that person get the category too? Suggested: only the ones nobody has sorted.
3. Is this list of buttons right, or do you want words of your own, such as "Committee"?
