import React, { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { FlatList, View } from 'react-native';
import { Button, Empty, Field, Group, Header, Notice, Pill, RecordMenu, Row, Screen, Segmented, Text, space, useTheme } from '@apps-hub/ui';
import { AiErrorNotice, HubIssueNotice } from './AiHubNotice.tsx';
import { hubIssueOf } from './aiHub.ts';
import InflowCore, { addCapturedListener, type MoneyQuestion, type MoneySummary, type PartyTotal, type Repeat, type ReportRow, type Status, type Txn } from 'inflow-core';
import { Bar } from './Bar.tsx';
import { whenLabel } from './format.ts';
import { duringPermissionPrompt } from './lockGrace.ts';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { NOT_SORTED, formatAmount, monthLabel, monthOverview, monthRange, partySubtitle, partyTitle, repeatLine, repeatNext, shiftMonth, signedAmount, withinMonth } from './money.ts';
import { ExportSheet } from './ExportSheet.tsx';
import { deleteTxnConfirm, txnName } from './records.ts';
import { reportNote, reportTitle } from './report.ts';
import { TxnEditSheet } from './TxnEditSheet.tsx';
import { TxnSheet } from './TxnSheet.tsx';
import { WhatForGroup } from './WhatForGroup.tsx';

const PAGE = 50;
const PARTIES_SHOWN = 10;
const SEARCH_WAIT_MS = 300;
const VIEWS = [
  { key: 'overview', label: 'Overview' },
  { key: 'reports', label: 'Reports' },
  { key: 'all', label: 'All' },
] as const;
type MoneyView = (typeof VIEWS)[number]['key'];
export type MoneyPlace = { y: number; view: MoneyView; allParties: boolean };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function TxnRow({ txn, now, onPress, onEdit, onDelete }: { txn: Txn; now: number; onPress: () => void; onEdit: () => void; onDelete: () => void }) {
  const name = txnName(txn);
  const confirm = deleteTxnConfirm();
  return (
    <Row
      onPress={onPress}
      title={name}
      subtitle={
        <View style={{ gap: 2 }}>
          <Text variant="caption" tone="muted">{`${txn.account} · ${whenLabel(txn.at, now)}`}</Text>
          {txn.own && <Pill label="Own transfer" />}
          {txn.byAi && <Pill label="Read by AI" />}
        </View>
      }
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Text variant="data" tone={txn.own ? 'muted' : txn.direction === 'in' ? 'ok' : 'text'}>
            {signedAmount(txn)}
          </Text>
          <RecordMenu
            title={name}
            actions={[
              { label: 'Edit name', onPress: onEdit },
              { label: 'Delete', onPress: onDelete, destructive: true, confirmTitle: confirm.title, confirmMessage: confirm.message, confirmLabel: confirm.confirmLabel },
            ]}
          />
        </View>
      }
    />
  );
}

function ReportsGroup({ onOpen }: { onOpen: (r: ReportRow) => void }) {
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [working, setWorking] = useState<number | 'now' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hubIssue = reports.map((r) => hubIssueOf(r.message)).find((i) => i !== null) ?? null;

  const load = useCallback(() => {
    try {
      setReports(InflowCore.listReports());
      setAllowed(InflowCore.notificationsAllowed());
    } catch {
      setNotice(LOAD_ERROR);
    }
  }, []);
  useEffect(load, [load]);

  const run = async (key: number | 'now', job: () => Promise<{ ok: boolean; message: string | null }>) => {
    setWorking(key);
    try {
      const r = await job();
      setNotice(r.ok ? null : (r.message ?? "Inflow couldn't make the report. Try again in a few minutes."));
    } catch {
      setNotice("Inflow couldn't make the report. Try again in a few minutes.");
    }
    setWorking(null);
    load();
  };
  const ask = async () => {
    try {
      await duringPermissionPrompt(() => InflowCore.askNotifications());
    } catch {
      setNotice(SAVE_ERROR);
    }
    load();
  };

  return (
    <View style={{ gap: space.md }}>
      <Group title="Reports">
        {reports.length === 0 && <Row title="No reports yet" subtitle="Inflow makes one every Sunday night and one at the start of each month." />}
        {reports.map((r) => (
          <Row
            key={r.id}
            title={reportTitle(r)}
            subtitle={
              <View style={{ gap: 2 }}>
                {r.headline !== null && <Text variant="meta" tone="muted">{r.headline}</Text>}
                {reportNote(r) !== null && <Text variant="meta" tone="muted">{reportNote(r)}</Text>}
              </View>
            }
            onPress={r.status === 'ready' ? () => onOpen(r) : undefined}
            trailing={reportNote(r) !== null ? <Button label="Try again" size="sm" variant="secondary" busy={working === r.id} disabled={working !== null} onPress={() => run(r.id, () => InflowCore.retryReport(r.id))} /> : undefined}
          />
        ))}
        {!allowed && <Row title="Get a notification when a report is ready" onPress={ask} />}
      </Group>
      {notice !== null && <AiErrorNotice text={notice} />}
      {hubIssue !== null && <HubIssueNotice issue={hubIssue} />}
      <Button label="Make a report now" variant="secondary" busy={working === 'now'} disabled={working !== null} onPress={() => run('now', () => InflowCore.makeReportNow())} />
    </View>
  );
}

export function MoneyScreen({ status, month, onMonth, place, onOpenParty, onOpenCategory, onOpenRules, onOpenStocks, onOpenReport }: {
  status: Status;
  // The month on screen, null = this month. App keeps it, so coming back from a list shows the month it was opened from.
  month: { year: number; month: number } | null;
  onMonth: (m: { year: number; month: number }) => void;
  // App keeps this one too: a page over Money takes Money away until it closes.
  place: RefObject<MoneyPlace | null>;
  onOpenParty: (p: PartyTotal) => void;
  // category null = not sorted yet
  onOpenCategory: (category: string | null, currency: string, ym: { year: number; month: number }) => void;
  onOpenRules: () => void;
  onOpenStocks: () => void;
  onOpenReport: (r: ReportRow) => void;
}) {
  const { c } = useTheme();
  const today = new Date();
  const ym = { year: month?.year ?? today.getFullYear(), month: month?.month ?? today.getMonth() };
  const [summary, setSummary] = useState<MoneySummary | null>(null);
  const [repeats, setRepeats] = useState<Repeat[]>([]);
  const [questions, setQuestions] = useState<MoneyQuestion[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Txn | null>(null);
  const [at] = useState(() => (place.current ??= { y: 0, view: 'overview', allParties: false }));
  const [view, setView] = useState<MoneyView>(at.view);
  const [allParties, setAllParties] = useState(at.allParties);
  useEffect(() => void Object.assign(at, { view, allParties }), [at, view, allParties]);
  // The page is short until the month has been read, so in its first second it goes back to its place each time it grows.
  const list = useRef<FlatList<Txn>>(null);
  const returnTo = useRef(at.y);
  useEffect(() => {
    const t = setTimeout(() => { returnTo.current = 0; }, 1000);
    return () => clearTimeout(t);
  }, []);
  const [editing, setEditing] = useState<Txn | null>(null);
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [exporting, setExporting] = useState(false);
  const searching = view === 'all' && applied !== '';
  const busy = useRef(false);
  const raw = useRef(0);
  const range = useMemo(() => monthRange(ym.year, ym.month), [ym.year, ym.month]);
  const isCurrent = ym.year === today.getFullYear() && ym.month === today.getMonth();

  // Pages are fetched until one holds a row from before the month, so `raw` counts rows fetched, not rows shown.
  const load = useCallback(
    (reset: boolean, last: Txn | null) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const limit = reset ? Math.max(PAGE, raw.current) : PAGE;
        const first = reset || last === null;
        // A search covers every month, so its pages are not trimmed to the month shown.
        const page = searching
          ? InflowCore.searchTxns(applied, first ? null : last.at, limit, first ? null : last.id)
          : InflowCore.listTxns(null, first ? range.to : last.at, limit, first ? null : last.id);
        const { rows, done } = searching ? { rows: page, done: false } : withinMonth(page, range.from, range.to);
        setTxns((prev) => (reset ? rows : [...prev, ...rows]));
        raw.current = reset ? page.length : raw.current + page.length;
        setMore(!done && page.length >= limit);
        if (reset) setSummary(InflowCore.money(range.from, range.to));
        setError(null);
        if (reset) {
          // Repeats cover all history and the questions the last week, not the month shown; a failure here only hides the group.
          try {
            setRepeats(InflowCore.repeats());
          } catch {
            setRepeats([]);
          }
          try {
            setQuestions(InflowCore.moneyQuestions());
          } catch {
            setQuestions([]);
          }
        }
      } catch {
        setError(LOAD_ERROR);
        setMore(false);
      } finally {
        busy.current = false;
        setLoaded(true);
      }
    },
    [range, searching, applied],
  );

  useEffect(() => {
    const t = setTimeout(() => setApplied(query.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    raw.current = 0;
    setLoaded(false);
    load(true, null);
    const sub = addCapturedListener(() => load(true, null));
    return () => sub.remove();
  }, [load]);

  const remove = (txn: Txn) => {
    try {
      InflowCore.deleteTxn(txn.id);
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    load(true, null);
  };

  const now = Date.now();
  const last = txns.length > 0 ? txns[txns.length - 1] : null;
  const move = (delta: number) => {
    setAllParties(false);
    onMonth(shiftMonth(ym.year, ym.month, delta));
  };
  const overviews = summary === null ? [] : monthOverview(summary);
  const manyCurrencies = overviews.length > 1;
  const parties = summary === null ? [] : allParties ? summary.parties : summary.parties.slice(0, PARTIES_SHOWN);

  const monthSwitcher = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Button label="Previous" variant="ghost" size="sm" onPress={() => move(-1)} />
      <Text variant="bodyStrong">{monthLabel(ym.year, ym.month)}</Text>
      <Button label="Next" variant="ghost" size="sm" onPress={() => move(1)} disabled={isCurrent} />
    </View>
  );

  const overview = (
    <>
      {overviews.map((o) => (
        <Group key={o.currency} title={manyCurrencies ? `${monthLabel(ym.year, ym.month)}, ${o.currency}` : monthLabel(ym.year, ym.month)}>
          <Row title="Money out" trailing={<Text variant="data">{formatAmount(o.moneyOut, o.currency)}</Text>} />
          <Row title="Money in" trailing={<Text variant="data">{formatAmount(o.moneyIn, o.currency)}</Text>} />
          <Row title="Net" trailing={<Text variant="data" tone={o.net < 0 ? 'text' : 'ok'}>{formatAmount(o.net, o.currency)}</Text>} />
          <Row title="Transactions" trailing={<Text variant="data">{String(o.count)}</Text>} />
        </Group>
      ))}
      <WhatForGroup questions={questions} now={now} onChanged={() => load(true, null)} />
      {overviews.map(
        (o) =>
          (o.categories.length > 0 || o.unsorted !== null) && (
            <Group key={o.currency} title={manyCurrencies ? `Where it went, ${o.currency}` : 'Where it went'}>
              {o.categories.map((cat) => (
                <Row
                  key={cat.category}
                  title={cat.category}
                  subtitle={`${plural(cat.count, 'payment', 'payments')} · ${Math.round(cat.share)}%`}
                  trailing={<Text variant="data">{formatAmount(cat.total, o.currency)}</Text>}
                  onPress={() => onOpenCategory(cat.category, o.currency, ym)}
                  accessibilityHint="Shows these payments"
                >
                  <Bar fraction={cat.share / 100} />
                </Row>
              ))}
              {o.unsorted !== null && (
                <Row
                  title={NOT_SORTED}
                  subtitle={`${plural(o.unsorted.count, 'payment', 'payments')} · ${Math.round(o.unsorted.share)}%`}
                  trailing={<Text variant="data">{formatAmount(o.unsorted.total, o.currency)}</Text>}
                  onPress={() => onOpenCategory(null, o.currency, ym)}
                  accessibilityHint="Shows these payments"
                >
                  <Bar fraction={o.unsorted.share / 100} />
                </Row>
              )}
            </Group>
          ),
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {overviews.length > 0 && (
          <Button label="Category rules" variant="secondary" size="sm" accessibilityHint="Always one category for a name or for words" onPress={onOpenRules} />
        )}
        <Button label="Stocks" variant="secondary" size="sm" accessibilityHint="Trades and dividends from your messages" onPress={onOpenStocks} />
      </View>
      {repeats.length > 0 && (
        <Group title="Repeats" footer="Worked out on your phone from payments that repeat. The next dates are guesses.">
          {repeats.map((r) => (
            <Row
              key={`${r.name}|${r.currency}|${r.cadence}`}
              title={r.name}
              subtitle={
                <View style={{ gap: 2 }}>
                  <Text variant="caption" tone="muted">{repeatLine(r)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    <Text variant="caption" tone="muted">{repeatNext(r.next, today.getFullYear())}</Text>
                    <Pill label="Likely" />
                  </View>
                </View>
              }
            />
          ))}
        </Group>
      )}
      {summary !== null && summary.parties.length > 0 && (
        <Group title="People and shops">
          {parties.map((p) => (
            <Row key={`${p.own}|${p.name ?? ''}|${p.currency}`} title={partyTitle(p)} subtitle={partySubtitle(p)} onPress={() => onOpenParty(p)} />
          ))}
          {!allParties && summary.parties.length > PARTIES_SHOWN && <Row title="See all" subtitle={`${summary.parties.length - PARTIES_SHOWN} more`} onPress={() => setAllParties(true)} />}
        </Group>
      )}
      {summary !== null && summary.accounts.length > 0 && (
        <Group title="Accounts">
          {summary.accounts.map((a) => (
            <Row key={`${a.account}|${a.currency}`} title={a.account} subtitle={`In ${formatAmount(a.moneyIn, a.currency)} · out ${formatAmount(a.moneyOut, a.currency)}`} />
          ))}
        </Group>
      )}
    </>
  );

  const header = (
    <View style={{ gap: space.xl, paddingTop: space.lg, paddingBottom: space.lg }}>
      <Header title="Money" />
      <Segmented options={VIEWS} value={view} onChange={setView} accessibilityLabel="Money view" />
      {view === 'all' && (
        <Field label="Search transactions" placeholder="Name, category, account or amount" value={query} onChangeText={setQuery} returnKeyType="search" autoCorrect={false} />
      )}
      {view === 'all' && <Button label="Export money as CSV" variant="secondary" size="sm" onPress={() => setExporting(true)} />}
      {view !== 'reports' && !searching && monthSwitcher}
      {view === 'reports' && <ReportsGroup onOpen={onOpenReport} />}
      {view !== 'reports' && !status.smsGranted && <Notice>Allow SMS in Settings to see your spending.</Notice>}
      {view !== 'reports' && error !== null && <Notice tone="danger">{error}</Notice>}
      {view !== 'reports' && !searching && summary !== null && summary.accounts.length === 0 && error === null && <Text tone="muted">No bank messages this month.</Text>}
      {view === 'overview' && overview}
      {view === 'all' && txns.length > 0 && <Text variant="caption" tone="muted">{searching ? 'Matches from every month' : 'Transactions'}</Text>}
    </View>
  );

  return (
    <Screen>
      <FlatList
        ref={list}
        onScroll={(e) => { at.y = e.nativeEvent.contentOffset.y; }}
        onContentSizeChange={() => returnTo.current > 0 && list.current?.scrollToOffset({ offset: returnTo.current, animated: false })}
        style={{ backgroundColor: c.bg }}
        data={view === 'all' ? txns : []}
        keyExtractor={(t) => String(t.id)}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxxl, gap: space.md }}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <Group>
            <TxnRow txn={item} now={now} onPress={() => setSelected(item)} onEdit={() => setEditing(item)} onDelete={() => remove(item)} />
          </Group>
        )}
        onEndReached={() => more && last !== null && load(false, last)}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          searching && loaded && error === null ? (
            <Empty title="No matches" body="Try a name, a category such as food, an account or an amount such as 8000." />
          ) : view === 'all' && loaded && error === null && summary !== null && summary.accounts.length > 0 ? (
            <Empty title="No transactions" body="Transactions for this month will appear here." />
          ) : null
        }
      />
      <TxnSheet
        txn={selected}
        onClose={() => setSelected(null)}
        onChanged={() => load(true, null)}
        onEdit={(t) => {
          setSelected(null);
          setEditing(t);
        }}
        onDeleted={() => {
          setSelected(null);
          load(true, null);
        }}
      />
      <ExportSheet visible={exporting} onClose={() => setExporting(false)} />
      <TxnEditSheet
        txn={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          load(true, null);
        }}
      />
    </Screen>
  );
}
