import React, { useCallback, useState } from 'react';
import { Group, Row, Text } from '@apps-hub/ui';
import InflowCore from 'inflow-core';
import { EMPTY } from './empty.ts';
import { NOT_SORTED, formatAmount, monthLabel, monthOverview, monthRange, type MonthOverview } from './money.ts';
import { TxnsScreen } from './TxnsScreen.tsx';

// The payments behind one "Where it went" row (category null = not sorted yet) of one month and currency, newest first.
export function CategoryScreen({ category, currency, year, month, onBack }: { category: string | null; currency: string; year: number; month: number; onBack: () => void }) {
  const { from, to } = monthRange(year, month);
  const [row, setRow] = useState<{ total: number; count: number }>({ total: 0, count: 0 });

  const loadPage = useCallback((before: number | null, limit: number, beforeId: number | null) => InflowCore.listCategoryTxns(category, currency, from, to, before, limit, beforeId), [category, currency, from, to]);
  // The Money tab's own number, read again with the list: a payment moved to another category leaves both.
  const onReload = useCallback(() => {
    const o: MonthOverview | undefined = monthOverview(InflowCore.money(from, to)).find((m) => m.currency === currency);
    setRow((category === null ? o?.unsorted : o?.categories.find((c) => c.category === category)) ?? { total: 0, count: 0 });
  }, [category, currency, from, to]);

  const header = (
    <Group title={monthLabel(year, month)}>
      <Row title="Money out" trailing={<Text variant="data">{formatAmount(row.total, currency)}</Text>} />
      <Row title="Payments" trailing={<Text variant="data">{String(row.count)}</Text>} />
    </Group>
  );
  return <TxnsScreen title={category ?? NOT_SORTED} header={header} empty={EMPTY.category} loadPage={loadPage} onReload={onReload} onBack={onBack} />;
}
