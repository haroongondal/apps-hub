# Inflow: "What was this for?"

Approved 2026-12-27, built 2026-12-28 (`core/WhatFor.kt`, `src/WhatForGroup.tsx`, `src/CategorySheet.tsx`). Addition 1 of the 2026-12-27 review. Size: S.

Since 2026-12-29 a remembered person is one kind of "category rule" (`category_rules`, v15), which also covers shops, money in and words; Change on
the person's page now says how many older payments move, the AI's own included, and asks. See the entry of that day in `docs/handoffs/inflow.md`.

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

One new table in the encrypted ledger (`InflowSchema` v14, `person_rules`): person key, category, date. Two marks per payment: `asked` (answered or
put away) and `by_rule` (sorted by the person's rule). "Stop" removes the rule. The table is never in the CSV export or in a share to another app;
an answered payment's category is, like every category chosen by hand.

## What leaves the phone

No new kind of data and no new place, but the answers do travel: an answered or remembered category goes out like one chosen by hand. With the
person's name it is in the payment rows Ask AI sends for a question and in the list of largest payments in a report request, and it is in the CSV.
The list of remembered people never leaves. Payments made to a remembered person since the Yes no longer go to the AI for a category; the bank's
own message about them still does, as before.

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

## The owner's answers (2026-12-27) and what was built from them

1. Only on the Money screen, no notification.
2. A Yes also sorts older payments to that person, but only those nobody has sorted. Built as: no category, or only the AI's "Sent to people". A
   purpose the AI gave (Rent) and a category chosen by hand stay.
3. The buttons as proposed.

- **Undo.** Change moves the payments the rule sorted, the answered one included, to the new category. Stop leaves them where they are. A
  payment sorted by hand moves with neither. One payment alone is changed on its own sheet, where "Always: Family" is the way back.
- **Who counts as a person.** Only payments the AI called "Sent to people" are asked about. With the AI off, or before its next run, Inflow cannot
  tell a person from a shop and asks nothing; a remembered person's payments are sorted all the same.
- **The bank's spelling.** A new payment has only the bank's name for the person. It is theirs when every named payment under that bank name is
  one person and that spelling holds every word of their clean name; it then takes that name, because the AI is no longer asked for one. "MOBILE
  ACCOUNT", or a name the bank cut short, goes to the AI as before. A name of only wallet, bank or generic words ("JAZZCASH MOBILE ACCOUNT") is nobody's: not asked about, no rule.
- **The number told is the number moved.** Yes says how many older payments it sorts. If that changed meanwhile, nothing moves and the new number is
  shown. A payment from before the Yes that the AI names later is not moved by the rule; it can be asked about.
- **After a forced rollback.** A build from before v14 does not know `by_rule`, so a category chosen by hand there keeps an old mark and a later
  Change can move it. Left as it is.
