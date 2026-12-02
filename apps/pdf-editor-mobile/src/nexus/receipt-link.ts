import type { DebitRow, LinkExtras, LinkResult } from 'nexus-links';

// library-core's ITEM_ID and app-link-contract's NEXUS_ITEM_ID: Inflow refuses any other shape.
const ITEM_ID = /^[0-9a-z]{16}$/;

/**
 * LINK_RECEIPT's extras for "Link in Inflow": the receipt's Nexus item id and the id of the Inflow payment the owner confirmed. Two opaque
 * ids only: no amount, no shop name, no date. Null (no button) for anything Inflow would refuse.
 */
export function linkReceiptExtras(itemId: string, debit: Pick<DebitRow, 'id'>): LinkExtras['com.haroon.inflow.action.LINK_RECEIPT'] | null {
  if (!ITEM_ID.test(itemId) || !Number.isSafeInteger(debit.id) || debit.id < 1) return null;
  return { nexusItem: itemId, txnId: debit.id };
}

export const LINK_HINT = 'Opens Inflow on this payment. Inflow keeps a link to this receipt, and shows Receipt in Nexus on the payment.';

export function linkOutcomeText(result: LinkResult): string {
  switch (result.status) {
    case 'done':
      return 'Linked in Inflow. The payment there now shows Receipt in Nexus.';
    case 'cancelled':
      return "You didn't link it.";
    case 'unavailable':
      return "Inflow isn't installed.";
    default:
      if (result.code === 'busy') return 'Wait a moment and tap again.';
      return "Inflow didn't accept it.";
  }
}
