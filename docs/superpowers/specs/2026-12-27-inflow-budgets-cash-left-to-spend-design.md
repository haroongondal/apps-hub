# Inflow: budgets, cash and "left to spend"

Not approved, not built. Addition 3 of the 2026-12-27 review. Stands in for paid money trackers. Size: M.

## What it is for

One honest number: what can still be spent this month, after the payments that are likely to come.

## What the person sees and does

- **First screen:** Money, Overview, on top: "Left to spend: PKR 38,000, about PKR 2,900 a day", and a bar. Below it: "Still to come: Internet,
  about Rs 4,500 around the 12th". A tap shows how the number was made, line by line.
- **Main action:** "Set a budget": one amount for the month and, only if wanted, one for a category. The last three months are shown beside the
  field, so the amount is not a guess.
- **Cash:** "Add cash spending": amount, category, done. By voice: the keyboard's own microphone in one field, "450 lunch"; the amount and
  category are shown for a Yes before saving.
- A category over its amount turns amber here. Notifications: see question 3.

## How the number is made

Month budget, minus money out so far (the Money tab's own number), minus the likely payments still to come. One currency at a time.

## What it builds on

- Money out: `core/MoneyTotals.kt`, the one function behind the Money tab and Ask AI.
- Still to come: `core/Recurring.kt` (Repeats), which gives a name, a usual amount and a likely day.
- Screens: `src/MoneyScreen.tsx`, `src/Bar.tsx`, the category list in `src/TxnSheet.tsx`.
- Cash rows: `SqlLedgerStore.add` with an account named "Cash".

## Data kept, and where

One new table in the encrypted ledger: the month budget and category budgets, each with the month it starts. Cash is an ordinary transaction with
a mark that the owner typed it, so it is in the totals, the reports and the CSV export.

## What leaves the phone

Budgets: nothing. Typed cash has no source message, so today's filter would let Ask AI send it, and reports send every payment's fields: see
question 2. Voice uses the keyboard the owner already has; Inflow records no sound.

## What could go wrong

- **Counted twice:** cash from the machine is already money out, and lunch paid from it would be counted again. So cash spending is taken out of
  "Cash withdrawal" first, and only what goes past it adds to money out. This must be settled before anything is built.
- A likely payment is a guess: it always says "about", has its own line, and leaves the sum when the real payment arrives.
- Salary on the 25th: a calendar month may be the wrong month (question 1).

## How it is tested

Pure Kotlin with the made-up month (`MadeUpMonth`): left plus spent plus to come equals the budget; cash inside and past a withdrawal; a repeat
already paid is not taken off twice; month edges in Karachi; two currencies. Money out always equals the Money tab.

## Left out

Income planning, savings goals, carrying money to the next month, shared budgets, bank balances (the messages do not always give one).

## Questions for the owner

1. Does your month start on the 1st, or on the day your salary comes?
2. May cash you type go to the AI like other payments, or stay on the phone only (suggested)?
3. Do you want a notification when a category goes over, without the amount on the lock screen, or only the amber bar (suggested)?
