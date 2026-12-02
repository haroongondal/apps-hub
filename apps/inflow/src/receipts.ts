const DAY_MS = 24 * 60 * 60 * 1000;
// Each photo costs one on-device OCR pass, so only the nearest are read.
export const RECEIPT_WINDOW = { beforeMs: 3 * DAY_MS, afterMs: DAY_MS };
export const MAX_PHOTOS_READ = 40;

export const receiptWindow = (at: number): { from: number; to: number } => ({
  from: at - RECEIPT_WINDOW.beforeMs,
  to: at + RECEIPT_WINDOW.afterMs,
});

const NUMBER = /\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?(?!\d)|\d+(?:\.\d{1,2})?/g;

export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const major = Number(m[0].replace(/[,\s]/g, ''));
    if (Number.isFinite(major)) out.push(Math.round(major * 100));
  }
  return out;
}

// Words of four letters or more: short ones ("the", "Pay") match almost anything.
const nameWords = (name: string): string[] =>
  name.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 4);

export interface ReceiptMatch { amountMatch: boolean; nameMatch: boolean; score: number }

export function matchReceipt(text: string, txn: { amount: number; counterparty: string | null }): ReceiptMatch {
  const amountMatch = amountsIn(text).includes(txn.amount);
  const lower = text.toLowerCase();
  const nameMatch = txn.counterparty !== null && nameWords(txn.counterparty).some((w) => lower.includes(w));
  return { amountMatch, nameMatch, score: (amountMatch ? 2 : 0) + (nameMatch ? 1 : 0) };
}

// I12: a receipt the owner linked from Nexus (LINK_RECEIPT). It sits beside the screenshot receipts above; both can show on one payment.
export type NexusOpen = 'opened' | 'missing' | 'none';

export const NEXUS_RECEIPT_TITLE = 'Receipt in Nexus';
export const NEXUS_RECEIPT_SUBTITLE = 'You linked a receipt to this payment in Nexus. Tap to open it there.';
export const NEXUS_MISSING = "Nexus isn't on this phone, so the receipt can't open. You can remove the link.";
export const NEXUS_LINK_GONE = 'This link is no longer saved.';
export const NEXUS_REMOVE = 'Remove link';

export const removeNexusLinkConfirm = () => ({
  title: 'Remove the link?',
  message: 'The receipt stays in Nexus. Only the link on this payment in Inflow goes.',
  confirmLabel: NEXUS_REMOVE,
});

/** What the sheet says after "Receipt in Nexus" was tapped: null when Nexus opened. 'missing' also shows Remove link. */
export function nexusOpenLine(result: NexusOpen): string | null {
  return result === 'opened' ? null : result === 'missing' ? NEXUS_MISSING : NEXUS_LINK_GONE;
}
