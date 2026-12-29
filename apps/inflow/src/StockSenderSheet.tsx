import React, { useEffect, useState } from 'react';
import { Button, Notice, Sheet, Text } from '@apps-hub/ui';
import InflowCore from 'inflow-core';
import { SAVE_ERROR } from './messages.ts';
import { NOT_WHOLE, STOCK_CHANGED, markStocksText, takeOutLabel } from './stocks.ts';

export type StockTarget = { itemId: number; name: string; sender: NonNullable<ReturnType<typeof InflowCore.stockSender>> };

// "This sender writes about my stocks": says what changes, and lets the person leave the payments the AI made in their totals.
export function StockSenderSheet({ target, onClose, onSaved }: { target: StockTarget | null; onClose: () => void; onSaved: () => void }) {
  const [s, setS] = useState<StockTarget['sender'] | null>(null);
  const [changed, setChanged] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setS(target?.sender ?? null);
    setChanged(false);
    setFailed(false);
  }, [target]);

  const mark = (takeOut: number | null) => {
    if (target === null || s === null) return;
    try {
      if (InflowCore.markStockSender(s.key, takeOut) !== null) {
        setChanged(true);
        setS(InflowCore.stockSender(target.itemId));
        return;
      }
    } catch {
      setFailed(true);
      return;
    }
    onSaved();
  };

  return (
    <Sheet visible={target !== null} onClose={onClose} title={target === null ? 'Stocks' : `Stocks from ${target.name}`} doneLabel="Cancel">
      {failed && <Notice tone="danger">{SAVE_ERROR}</Notice>}
      {changed && <Notice tone="warn">{STOCK_CHANGED}</Notice>}
      {s !== null && (
        <>
          <Text>{markStocksText(s.payments, s)}</Text>
          {!s.whole && <Notice>{NOT_WHOLE}</Notice>}
          <Button label={s.payments === 0 ? 'Read their messages' : 'Leave them in my totals'} onPress={() => mark(null)} block />
          {s.payments > 0 && <Button label={takeOutLabel(s.payments)} variant="secondary" onPress={() => mark(s.payments)} block />}
        </>
      )}
    </Sheet>
  );
}
