import React, { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { View, type TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Empty, Field, Group, Header, JarvisButton, Notice, Readout, Row, Screen, Text, space } from '@apps-hub/ui';
import type { SuggestionRow } from '@apps-hub/autopilot-contract';
import { jarvisLink } from 'ai-hub-client';
import InflowCore, { addCapturedListener, addSuggestionsListener, type HomeSummary, type Item, type ItemFilter, type MoneySummary, type PaidHint, type Status } from 'inflow-core';
import { dueLabel } from './ai.ts';
import { TRY_AGAIN, waitingSummary } from './autopilot.ts';
import { AutopilotSettings } from './AutopilotSettings.tsx';
import { Bar } from './Bar.tsx';
import { startOfToday, whenLabel } from './format.ts';
import { ItemRow } from './ItemRow.tsx';
import { ItemSheet } from './ItemSheet.tsx';
import { healthNotice } from './health.ts';
import { homeHealthLines, todayKey } from './medicines.ts';
import { LOAD_ERROR, SAVE_ERROR } from './messages.ts';
import { formatAmount, monthOverview, monthRange } from './money.ts';
import { ConversationMenu, ItemMenu, itemRenameTarget } from './RecordMenus.tsx';
import { RenameSheet, type RenameTarget } from './RenameSheet.tsx';
import { TodoSheet, type TodoTarget } from './TodoSheet.tsx';
import { ActionNotice, loadPaidHints, SuggestionRowItem, SuggestionsScreen, useSuggestionActions } from './SuggestionsScreen.tsx';
import { useScrollPlace } from './useScrollPlace.ts';

const WAITING_SHOWN = 3;
const FOUND_SHOWN = 5;
const SEARCH_WAIT_MS = 300;
const EMPTY_TEXT = "New notifications will appear here as they arrive. Inflow can't read ones that came before it was set up.";

export type HomePlace = { y: number; query: string };

export function HomeScreen({
  status,
  refreshStatus,
  place,
  onOpen,
  onOpenContacts,
  onOpenMoney,
  onOpenApps,
  onOpenTodos,
  onOpenHealth,
  onOpenMedicines,
  searching,
  onSearching,
}: {
  status: Status;
  refreshStatus: () => void;
  // App keeps it: a page over Home takes Home away until it closes.
  place: RefObject<HomePlace>;
  onOpen: (filter: ItemFilter, title: string) => void;
  onOpenContacts: (pkg: string, title: string) => void;
  onOpenMoney: () => void;
  onOpenApps: () => void;
  onOpenTodos: () => void;
  onOpenHealth: () => void;
  onOpenMedicines: () => void;
  /** The widget's Search button: puts the cursor in the search box, once. */
  searching: boolean;
  onSearching: () => void;
}) {
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [money, setMoney] = useState<MoneySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState(place.current.query);
  const [found, setFound] = useState<Item[] | null>(null);
  const searchBox = useRef<TextInput>(null);
  const searchY = useRef(0);
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    if (!searching) return;
    onSearching();
    setShowSuggestions(false);
    setShowAutopilot(false);
    // After the unlock prompt has gone, or the keyboard stays away; to the top, or waiting suggestions push the box under the keyboard.
    setTimeout(() => {
      scroller.current?.scrollTo({ y: Math.max(0, searchY.current - top - space.lg), animated: true });
      searchBox.current?.focus();
    }, 300);
  }, [searching, onSearching, top]);
  const [selected, setSelected] = useState<Item | null>(null);
  const [renaming, setRenaming] = useState<RenameTarget | null>(null);
  const [dating, setDating] = useState<TodoTarget>(null);
  const [waiting, setWaiting] = useState<SuggestionRow[]>([]);
  const [paid, setPaid] = useState<Map<number, PaidHint>>(new Map());
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [healthLine, setHealthLine] = useState<string | null>(null);
  const [medicineLine, setMedicineLine] = useState<string | null>(null);
  const [showAutopilot, setShowAutopilot] = useState(false);
  const keep = useScrollPlace(place, !showSuggestions && !showAutopilot);
  const scroller = keep.scrollRef;

  const loadWaiting = useCallback(() => {
    try {
      const rows = InflowCore.suggestions(['waiting'], 50);
      setWaiting(rows);
      setPaid(loadPaidHints(rows));
    } catch {
      setError(LOAD_ERROR);
    }
  }, []);
  const actions = useSuggestionActions(loadWaiting);
  const { message } = actions;

  const load = useCallback(() => {
    try {
      setSummary(InflowCore.home(startOfToday()));
      const now = new Date();
      const { from, to } = monthRange(now.getFullYear(), now.getMonth());
      setMoney(InflowCore.money(from, to));
      setError(null);
    } catch {
      setError(LOAD_ERROR);
    }
    // The Health row's line; a failed read only means the plain line.
    try {
      const at = Date.now();
      const day = todayKey(at);
      const lines = homeHealthLines(InflowCore.dosesBetween(day, day), InflowCore.healthDays(day, day)[0]?.steps ?? null, at);
      setHealthLine(lines.health);
      setMedicineLine(lines.medicine);
    } catch {
      setHealthLine(null);
      setMedicineLine(null);
    }
  }, []);

  // A failed import is not worth a message: the next open or pull tries again. New items reload Home through onCaptured.
  const importSms = useCallback(() => {
    if (!status.smsGranted) return;
    InflowCore.importSms().catch(() => {});
  }, [status.smsGranted]);

  // Only when signed in; Settings shows any error.
  const syncGmail = useCallback(() => {
    try {
      if (InflowCore.gmailStatus().address === null) return;
    } catch {
      return;
    }
    InflowCore.syncGmail().catch(() => {});
  }, []);

  // The newest matches show while typing; the search key and "See all" open the whole list.
  const find = useCallback(() => {
    const q = query.trim();
    try {
      setFound(q === '' ? null : InflowCore.listItems({ kind: 'search', query: q }, null, FOUND_SHOWN, null));
    } catch {
      setError(LOAD_ERROR);
    }
  }, [query]);
  useEffect(() => {
    const t = setTimeout(find, SEARCH_WAIT_MS);
    return () => clearTimeout(t);
  }, [find]);

  useEffect(() => {
    load();
    loadWaiting();
    importSms();
    syncGmail();
    const sub = addCapturedListener(load);
    const waitingSub = addSuggestionsListener(loadWaiting);
    return () => {
      sub.remove();
      waitingSub.remove();
    };
  }, [load, loadWaiting, importSms, syncGmail]);

  // Wave 27 cross-app pass: a load that failed can be repeated safely from the notice.
  const retryLoad = () => {
    setError(null);
    load();
    loadWaiting();
  };

  const pull = () => {
    setRefreshing(true);
    refreshStatus();
    load();
    loadWaiting();
    importSms();
    syncGmail();
    setRefreshing(false);
  };

  const now = Date.now();
  const notice = healthNotice(status, now);
  const reloadFound = () => {
    load();
    find();
  };
  const search = () => {
    const q = query.trim();
    if (q !== '') onOpen({ kind: 'search', query: q }, `Search: ${q}`);
  };
  const doAction = (action: 'access' | 'reconnect') => {
    try {
      if (action === 'access') InflowCore.openNotificationAccess();
      else InflowCore.reconnect();
    } catch {
      setError(LOAD_ERROR);
      return;
    }
    refreshStatus();
    load();
  };
  const markDone = (apply: () => void) => {
    try {
      apply();
    } catch {
      setError(SAVE_ERROR);
      return;
    }
    load();
  };
  const openTodoItem = (itemId: number) => {
    try {
      setSelected(InflowCore.getItem(itemId));
    } catch {
      setError(LOAD_ERROR);
    }
  };
  const { count, headline } = waitingSummary(waiting);
  const empty = summary !== null && !summary.hasItems;
  // The card shows one currency (PKR is the only one so far).
  const overview = money === null ? null : (monthOverview(money)[0] ?? null);

  // One row each inside the nearest group, not a group of one row (ux-audit I4).
  const healthRow = <Row title="Health" subtitle={healthLine ?? 'Steps, sleep, medicines and journal'} onPress={onOpenHealth} />;
  const allApps = <Row title="All apps" subtitle="Every app Inflow saves from" onPress={onOpenApps} />;

  if (showAutopilot) return <AutopilotSettings onBack={() => setShowAutopilot(false)} />;
  if (showSuggestions) {
    return (
      <SuggestionsScreen
        onBack={() => {
          setShowSuggestions(false);
          loadWaiting();
        }}
        onOpenAutopilot={() => setShowAutopilot(true)}
      />
    );
  }

  return (
    <Screen scroll {...keep} refreshing={refreshing} onRefresh={pull}>
      <Header title="Inflow" trailing={<JarvisButton jarvis={jarvisLink} />} />
      {error !== null && (
        <Notice tone="danger" action={error === LOAD_ERROR ? <Button label={TRY_AGAIN} size="sm" onPress={retryLoad} /> : undefined}>
          {error}
        </Notice>
      )}
      {notice && (
        <Notice
          tone={notice.tone}
          title={notice.title}
          action={
            notice.action && <Button label={notice.action === 'access' ? 'Open notification access' : 'Reconnect'} variant="secondary" size="sm" onPress={() => doAction(notice.action!)} />
          }
        >
          {notice.body}
        </Notice>
      )}
      <View onLayout={(e) => { searchY.current = e.nativeEvent.layout.y; }}>
        <Field ref={searchBox} label="Search" placeholder="Search everything you saved" value={query} onChangeText={(q) => { place.current.query = q; setQuery(q); }} onSubmitEditing={search} returnKeyType="search" />
      </View>
      {found !== null && (
        <Group title="Found">
          {found.length === 0 && <Row title={<Text tone="muted">Nothing you saved matches.</Text>} />}
          {found.map((i) => (
            <ItemRow key={i.id} item={i} now={now} onPress={() => setSelected(i)} menu={<ItemMenu item={i} onRename={setRenaming} onChanged={reloadFound} onError={setError} />} />
          ))}
          {found.length === FOUND_SHOWN && <Row title="See all" onPress={search} />}
        </Group>
      )}
      {summary !== null && summary.important.length > 0 && (
        <Group title="Important">
          {summary.important.map((i) => (
            <ItemRow
              key={i.id}
              item={i}
              now={now}
              onPress={() => setSelected(i)}
              menu={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Button label="Done" variant="secondary" size="sm" onPress={() => markDone(() => InflowCore.markHandled(i.id))} />
                  <ItemMenu item={i} onRename={setRenaming} onChanged={load} onError={setError} />
                </View>
              }
            />
          ))}
          {summary.olderAlerts > 0 && (
            <Row title={`${summary.olderAlerts} older security ${summary.olderAlerts === 1 ? 'alert' : 'alerts'}`} onPress={() => onOpen({ kind: 'alerts' }, 'Security alerts')} />
          )}
        </Group>
      )}
      {summary !== null && (
        <Group title="Coming up">
          {medicineLine !== null && <Row title={medicineLine} onPress={onOpenMedicines} accessibilityHint="Opens Medicines" />}
          {summary.comingUp.length === 0 && medicineLine === null ? (
            <Row title={<Text tone="muted">Nothing coming up.</Text>} />
          ) : (
            summary.comingUp.map((t) => (
              <Row
                key={t.id}
                title={t.text}
                subtitle={dueLabel(t.dueAt, now)}
                onPress={() => (t.itemId === 0 ? setDating(t) : openTodoItem(t.itemId))}
                trailing={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    {t.dueAt === null && <Button label="Set date" variant="ghost" size="sm" onPress={() => setDating(t)} />}
                    <Button label="Done" variant="secondary" size="sm" onPress={() => markDone(() => InflowCore.setTodoDone(t.id, true))} />
                  </View>
                }
              />
            ))
          )}
          <Row title="See all" onPress={onOpenTodos} />
          {healthRow}
        </Group>
      )}
      {summary === null && <Group>{healthRow}</Group>}
      {count > 0 && (
        <Group title="Waiting" footer={headline}>
          {waiting.slice(0, WAITING_SHOWN).map((r) => (
            <SuggestionRowItem key={r.id} row={r} now={now} actions={actions} paid={paid.get(r.id)} />
          ))}
          <Row title="See all" onPress={() => setShowSuggestions(true)} />
        </Group>
      )}
      {message !== null && <ActionNotice message={message} />}
      <Group title="Money">
        {!status.smsGranted ? (
          <Row title={<Text tone="muted">Allow SMS in Settings to see your spending.</Text>} onPress={onOpenMoney} />
        ) : overview === null ? (
          <Row title={<Text tone="muted">No bank messages this month.</Text>} onPress={onOpenMoney} />
        ) : (
          <Row
            title={
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl }}>
                <Readout label="Out this month" value={formatAmount(overview.moneyOut, overview.currency)} />
                <Readout label="In this month" value={formatAmount(overview.moneyIn, overview.currency)} tone="ok" />
              </View>
            }
            onPress={onOpenMoney}
          >
            {overview.categories.slice(0, 3).map((cat) => (
              <View key={cat.category} style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="meta">{cat.category}</Text>
                  <Text variant="meta" tone="muted">{`${Math.round(cat.share)}%`}</Text>
                </View>
                <Bar fraction={cat.share / 100} />
              </View>
            ))}
          </Row>
        )}
      </Group>
      {summary !== null && summary.inbox.length > 0 && (
        <Group title="Inbox">
          {summary.inbox.map((a) => (
            <Row
              key={a.pkgs[0]}
              title={a.label}
              subtitle={a.today > 0 ? `${a.today} today` : whenLabel(a.lastAt, now)}
              onPress={() => onOpenContacts(a.pkgs[0], a.label)}
            />
          ))}
          {allApps}
        </Group>
      )}
      {empty && <Empty title="Nothing saved yet" body={EMPTY_TEXT} />}
      {summary !== null && summary.hasItems && (
        <Group title="Recent chats">
          {summary.conversations.map((r) => (
            <Row
              key={r.key}
              title={r.name}
              subtitle={
                <Text variant="meta" tone="muted" numberOfLines={1}>
                  {r.lastText}
                </Text>
              }
              onPress={() => onOpen({ kind: 'conversation', key: r.key }, r.name)}
              trailing={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Text variant="caption" tone="muted" align="right">
                    {r.today > 0 ? `${whenLabel(r.lastAt, now)}\n${r.today} today` : whenLabel(r.lastAt, now)}
                  </Text>
                  <ConversationMenu conversationKey={r.key} name={r.name} onRename={setRenaming} onChanged={load} onError={setError} />
                </View>
              }
            />
          ))}
          <Row title="See all" onPress={() => onOpen({ kind: 'all' }, 'Everything')} />
          {summary.inbox.length === 0 && allApps}
        </Group>
      )}
      <ItemSheet
        item={selected}
        onClose={() => setSelected(null)}
        onRename={(item) => {
          setSelected(null);
          setRenaming(itemRenameTarget(item));
        }}
        onDeleted={() => {
          setSelected(null);
          reloadFound();
        }}
        onShowSender={(name) => {
          setSelected(null);
          onOpen({ kind: 'sender', name }, name);
        }}
      />
      <RenameSheet
        target={renaming}
        onClose={() => setRenaming(null)}
        onSaved={() => {
          setRenaming(null);
          reloadFound();
        }}
      />
      <TodoSheet
        target={dating}
        onClose={() => setDating(null)}
        onSaved={() => {
          setDating(null);
          load();
        }}
      />
    </Screen>
  );
}
