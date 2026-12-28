import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Image, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Empty, Field, Group, Header, Notice, RecordMenu, Row, Screen, Segmented, Sheet, Text, ThemeProvider, confirmAction, palette, radius, space, useTheme } from '@apps-hub/ui';
import ClipboardCore, { type Clip } from 'clipboard-core';
import { KEEP_CHOICES, clipSubtitle, clipTitle, keepLabel, uncopiedNotice } from './src/rows';
import { clipTodo, inflowOutcomeMessage, parseInflowOutcome, type InflowTodo } from './src/inflow';
import { saveErrors, type SaveErrors } from './src/saved';
import { PAUSE_CHOICES, isPaused, pausedText, pickerRows } from './src/pause';
import { smartActions, type SmartAction } from './src/smart';
import { SwipeToDelete } from './src/SwipeToDelete';

const LIMIT = 200;
const UNDO_MS = 5000;
const NOTICE_MS = 4000;

export default function App() {
  return (
    <ThemeProvider brand="clipboard">
      <Home />
    </ThemeProvider>
  );
}

function Home() {
  const [service, setService] = useState(() => ClipboardCore.getServiceState());
  const [clips, setClips] = useState<Clip[]>(() => ClipboardCore.recent(LIMIT));
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [keep, setKeep] = useState(() => ClipboardCore.getRetentionDays());
  const [nexusPinned, setNexusPinned] = useState(() => ClipboardCore.getNexusReadsPinned());
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Clip[]>([]);
  const [more, setMore] = useState(false);
  const [pausedUntil, setPausedUntil] = useState(() => ClipboardCore.getPausedUntil());
  const [never, setNever] = useState(() => ClipboardCore.getNeverSaveApps());
  const [pickerOpen, setPickerOpen] = useState(false);
  // Settings sit in a sheet, so the status notices, Search and the clips come first (ux-audit C1).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apps, setApps] = useState<{ pkg: string; label: string }[]>([]);
  const [appQuery, setAppQuery] = useState('');
  /** The open "Save with a name" sheet; `id` is the clip or saved text it was opened from, null for a new one. */
  const [draft, setDraft] = useState<{ id: number | null; name: string; text: string; errors: SaveErrors } | null>(null);
  const [pending, setPending] = useState<Clip | null>(null);
  const pendingRef = useRef<Clip | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { c } = useTheme();

  const reload = useCallback(() => setClips(ClipboardCore.recent(LIMIT)), []);
  // The row disappears at once; the clip is only removed when Undo times out or the app leaves the screen.
  const commit = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const clip = pendingRef.current;
    if (!clip) return;
    pendingRef.current = null;
    setPending(null);
    ClipboardCore.remove(clip.id);
    reload();
  }, [reload]);
  const refresh = useCallback(() => {
    setService(ClipboardCore.getServiceState());
    ClipboardCore.captureNow();
    reload();
  }, [reload]);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? refresh() : commit()));
    return () => sub.remove();
  }, [refresh, commit]);
  useEffect(() => {
    const sub = ClipboardCore.addListener('onClip', reload);
    return () => sub.remove();
  }, [reload]);
  // A timed pause ends by itself: re-read when it is due so the notice goes away.
  useEffect(() => {
    if (pausedUntil <= 0 || pausedUntil >= Number.MAX_SAFE_INTEGER) return;
    const id = setTimeout(() => setPausedUntil(ClipboardCore.getPausedUntil()), Math.max(0, pausedUntil - Date.now()) + 250);
    return () => clearTimeout(id);
  }, [pausedUntil]);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    ClipboardCore.setPalettes(JSON.stringify({ light: palette('clipboard', 'light'), dark: palette('clipboard', 'dark') }));
  }, []);

  // Search runs in native after folding Arabic and Urdu spellings; a blank box shows the newest clips as before.
  const searching = query.trim().length > 0;
  useEffect(() => {
    if (!searching) {
      setFound([]);
      setMore(false);
      return;
    }
    const page = ClipboardCore.search(query, LIMIT, 0);
    setFound(page);
    setMore(page.length === LIMIT);
  }, [query, searching, clips]);
  const showMore = () => {
    const page = ClipboardCore.search(query, LIMIT, found.length);
    setFound((prev) => prev.concat(page));
    setMore(page.length === LIMIT);
  };

  const copy = (clip: Clip) => {
    const copied = ClipboardCore.copy(clip.id);
    setNotice(copied ? { text: 'Copied. Long-press a text field to paste.', tone: 'ok' } : { text: uncopiedNotice(clip), tone: 'warn' });
    reload();
  };
  const togglePin = (clip: Clip) => {
    ClipboardCore.setPinned(clip.id, !clip.pinned);
    reload();
    setNotice({ text: clip.pinned ? 'Unpinned. It goes after the time you keep clips for.' : clip.kind === 'code' ? 'Pinned. A one-time code still goes after 10 minutes.' : 'Pinned. It stays until you delete it.', tone: 'ok' });
  };
  const openDraft = (clip?: Clip) => setDraft({ id: clip?.id ?? null, name: clip?.label ?? '', text: clip?.text ?? '', errors: {} });
  const saveDraft = () => {
    if (!draft) return;
    const outcome = ClipboardCore.saveText(draft.id, draft.name, draft.text);
    if (outcome !== 'saved') return setDraft({ ...draft, errors: saveErrors(outcome) });
    setDraft(null);
    reload();
    setNotice({ text: 'Saved. It comes first in the bubble and stays until you delete it.', tone: 'ok' });
  };
  const changeKeep = (key: string) => {
    const days = Number(key);
    ClipboardCore.setRetentionDays(days);
    setKeep(days);
    reload();
  };
  // Every smart action runs only from this tap; nothing opens on its own.
  const runAction = (action: SmartAction) => {
    if (action.copy) {
      ClipboardCore.copyText(action.copy);
      setNotice({ text: 'IBAN copied. Long-press a text field to paste.', tone: 'ok' });
      return;
    }
    if (action.uri && ClipboardCore.openAction(action.uri)) return;
    setNotice({ text: 'No app on this phone can open that. Copy the clip and paste it where you need it.', tone: 'warn' });
  };
  // Only from this tap, in this screen: Inflow shows its own "Add to-do?" screen and adds nothing until the owner taps Add there.
  const addToInflow = async (todo: InflowTodo) => {
    let raw: unknown;
    try {
      raw = await ClipboardCore.addToInflow(todo.title, todo.note, todo.source);
    } catch {
      raw = 'refused';
    }
    const message = inflowOutcomeMessage(parseInflowOutcome(raw));
    if (message) setNotice(message);
  };
  const pause = (choice: string) => setPausedUntil(ClipboardCore.pauseSaving(choice));
  const resume = () => {
    ClipboardCore.resumeSaving();
    setPausedUntil(0);
  };
  const togglePicker = () => {
    if (!pickerOpen && apps.length === 0) setApps(ClipboardCore.listLaunchableApps());
    setPickerOpen(!pickerOpen);
  };
  const changeNever = (pkg: string, on: boolean) => {
    ClipboardCore.setNeverSaveApp(pkg, on);
    setNever(ClipboardCore.getNeverSaveApps());
  };
  const changeNexusPinned = (on: boolean) => {
    ClipboardCore.setNexusReadsPinned(on);
    setNexusPinned(ClipboardCore.getNexusReadsPinned());
  };
  const remove = (clip: Clip) => {
    commit();
    pendingRef.current = clip;
    setPending(clip);
    setNotice(null);
    timer.current = setTimeout(commit, UNDO_MS);
  };
  const undo = () => {
    if (timer.current) clearTimeout(timer.current);
    pendingRef.current = null;
    setPending(null);
  };
  const clearAll = () => {
    // A saved text waiting for Undo goes now: Clear all keeps saved texts, so it would come back.
    commit();
    ClipboardCore.clearAll();
    reload();
    setNotice({ text: 'All clips cleared.', tone: 'ok' });
  };
  const askClearAll = () =>
    confirmAction({
      title: 'Clear all clips?',
      message: `This removes ${history.length} ${history.length === 1 ? 'clip' : 'clips'} from this phone, pinned ones too. Saved texts stay. It can\u2019t be undone.`,
      confirmLabel: 'Clear all',
      onConfirm: clearAll,
    });

  const now = Date.now();
  const shown = (searching ? found : clips).filter((clip) => clip.id !== pending?.id);
  const history = shown.filter((clip) => !clip.label);
  const header = (
    <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.xl }}>
      <Header
        title="Clipboard"
        subtitle={`Everything you copy, kept for ${keepLabel(keep)}`}
        trailing={<Button label="Settings" variant="secondary" size="sm" onPress={() => setSettingsOpen(true)} accessibilityHint="How long clips are kept, pausing, apps never saved from, and Nexus" />}
      />
      {!service.enabled ? (
        <Notice
          tone="warn"
          title="Capture is off"
          action={<Button label="Turn on" size="sm" onPress={ClipboardCore.openAccessibilitySettings} />}
        >
          Turn on Clipboard in Accessibility settings, under Downloaded apps, so copies are saved while you use other apps. If the
          switch is grey, open App info for Clipboard, tap the menu at the top right, then Allow restricted settings, and try again.
        </Notice>
      ) : !service.connected ? (
        <Notice
          tone="warn"
          title="Capture isn't running"
          action={<Button label="Open settings" size="sm" onPress={ClipboardCore.openAccessibilitySettings} />}
        >
          Clipboard is switched on but the phone stopped it. Turn on Autostart for Clipboard in the Security app, then turn
          Clipboard off and on again in Accessibility settings.
        </Notice>
      ) : null}
      {isPaused(pausedUntil, now) ? (
        <Notice tone="warn" title="Saving is paused" action={<Button label="Resume" size="sm" onPress={resume} />}>
          {pausedText(pausedUntil, now)}
        </Notice>
      ) : null}
      {pending ? (
        <Notice action={<Button label="Undo" variant="secondary" size="sm" onPress={undo} />}>{pending.label ? 'Saved text deleted.' : 'Clip deleted.'}</Notice>
      ) : notice ? (
        <Notice tone={notice.tone}>{notice.text}</Notice>
      ) : null}
      <Field
        label="Search clips"
        value={query}
        onChangeText={setQuery}
        placeholder="Search what you copied"
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
      />
      <Button label="New saved text" variant="secondary" size="sm" onPress={() => openDraft()} accessibilityHint="Keeps a text you type often under a name, first in the bubble" />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs, minHeight: 32 }}>
        <Text variant="caption" tone="muted" accessibilityRole="header">
          History
        </Text>
        {history.length > 0 && !searching ? <Button label="Clear all" variant="ghost" size="sm" tone="danger" onPress={askClearAll} /> : null}
      </View>
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={shown}
        keyExtractor={(clip) => String(clip.id)}
        ListHeaderComponent={header}
        ListEmptyComponent={
          searching ? (
            <Empty
              title="No clips match"
              body="Passwords and one-time codes are never searchable. Try fewer words."
              action={<Button label="Clear search" variant="secondary" onPress={() => setQuery('')} />}
            />
          ) : (
            <Empty title="Nothing saved yet" body="Copy something in any app and it appears here." />
          )
        }
        ListFooterComponent={
          searching && more ? (
            <View style={{ padding: space.lg }}>
              <Button label="Show more" variant="secondary" onPress={showMore} />
            </View>
          ) : null
        }
        ItemSeparatorComponent={GroupSeparator}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxxl }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => {
          const smart = smartActions(item);
          // An IBAN keeps its own "Pay account" to-do; any other plain text clip gets its first 200 characters.
          const generic = smart.some((a) => a.todo) ? null : clipTodo(item);
          const inflow = smart.flatMap((a) => (a.todo ? [a.todo] : [])).concat(generic ? [generic] : []);
          const own = item.label
            ? [{ name: 'edit', label: 'Edit', run: () => openDraft(item) }]
            : [{ name: 'pin', label: item.pinned ? 'Unpin' : 'Pin', run: () => togglePin(item) }];
          if (!item.label && item.kind === 'text' && item.text) own.push({ name: 'name', label: 'Save with a name', run: () => openDraft(item) });
          return (
            <GroupItem first={index === 0} last={index === shown.length - 1}>
              <SwipeToDelete
                label={`${clipTitle(item)}, ${clipSubtitle(item, now)}`}
                onPress={() => copy(item)}
                onDelete={() => remove(item)}
                actions={[
                  ...own,
                  ...smart.map((a) => ({ name: a.kind, label: a.accessibilityLabel, run: () => runAction(a) })),
                  ...inflow.map((todo) => ({ name: 'inflow', label: 'Add to Inflow', run: () => addToInflow(todo) })),
                ]}
              >
                <Row
                  title={<Text numberOfLines={3}>{clipTitle(item)}</Text>}
                  subtitle={<Text variant="meta" tone="muted" numberOfLines={3}>{clipSubtitle(item, now)}</Text>}
                  onPress={() => copy(item)}
                  leading={
                    item.thumb ? (
                      <Image source={{ uri: item.thumb }} accessibilityLabel="Image preview" style={{ width: 48, height: 48, borderRadius: radius.control }} resizeMode="cover" />
                    ) : undefined
                  }
                  trailing={
                    <RecordMenu
                      title={clipTitle(item).slice(0, 40)}
                      accessibilityLabel="More actions for this clip"
                      actions={[
                        { label: 'Copy', onPress: () => copy(item) },
                        ...own.map((a) => ({ label: a.label, onPress: a.run })),
                        ...smart.map((a) => ({ label: a.label, onPress: () => runAction(a) })),
                        ...inflow.map((todo) => ({ label: 'Add to Inflow', onPress: () => addToInflow(todo) })),
                        { label: 'Delete', onPress: () => remove(item) },
                      ]}
                    />
                  }
                >
                  {smart.length > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      {smart.map((a) => (
                        <Button
                          key={a.kind}
                          label={a.label}
                          accessibilityLabel={a.accessibilityLabel}
                          size="sm"
                          variant="secondary"
                          onPress={() => runAction(a)}
                        />
                      ))}
                      {inflow.map((todo) => (
                        <Button
                          key="inflow"
                          label="Add to Inflow"
                          accessibilityLabel={`Add a to-do in Inflow: ${todo.title}`}
                          size="sm"
                          variant="secondary"
                          onPress={() => addToInflow(todo)}
                        />
                      ))}
                    </View>
                  ) : null}
                </Row>
              </SwipeToDelete>
            </GroupItem>
          );
        }}
      />
      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Settings">
        <View style={{ gap: space.sm }}>
          <Text variant="caption" tone="muted" accessibilityRole="header">
            Keep clips for
          </Text>
          <Segmented
            options={KEEP_CHOICES.map((d) => ({ key: String(d), label: keepLabel(d) }))}
            value={String(keep)}
            onChange={changeKeep}
            accessibilityLabel="Keep clips for"
          />
          <Text variant="meta" tone="muted">
            Pinned clips and saved texts stay until you delete them, except a one-time code, which goes after 10 minutes.
          </Text>
        </View>
        <Group title="Saving">
          {isPaused(pausedUntil, now) ? null : (
            <Row title="Pause saving" subtitle="Nothing you copy is saved while it is paused. The bubble still pastes your saved clips.">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.sm }}>
                {PAUSE_CHOICES.map((p) => (
                  <Button key={p.key} label={p.label} variant="secondary" size="sm" onPress={() => pause(p.key)} />
                ))}
              </View>
            </Row>
          )}
          <Row
            title="Never save from these apps"
            subtitle={never.length === 0 ? 'No apps chosen.' : `${never.length} ${never.length === 1 ? 'app' : 'apps'} chosen. Copies from them are not saved.`}
            trailing={<Button label="Choose" variant="secondary" size="sm" onPress={togglePicker} />}
          />
        </Group>
        <Group title="Other apps">
          <Row
            title="Let Nexus read my pinned clips"
            subtitle="Nexus can read the clips you pinned, and may send them to AI when you turn on Ask my life. Saved texts, clips that apps mark as passwords, one-time codes and pictures never go. Don't pin a password."
            trailing={
              <Switch
                value={nexusPinned}
                onValueChange={changeNexusPinned}
                accessibilityLabel="Let Nexus read my pinned clips"
                trackColor={{ false: c.line, true: c.accent }}
                thumbColor={nexusPinned ? c.surface : c.muted}
              />
            }
          />
        </Group>
        {/* Its own sheet, so the search box is at the top and the keyboard does not cover the results. */}
        <Sheet visible={pickerOpen} onClose={togglePicker} title="Never save from">
          <View style={{ gap: space.sm }}>
            <Field label="Find an app" value={appQuery} onChangeText={setAppQuery} placeholder="App name" autoCorrect={false} autoCapitalize="none" />
            {pickerRows(apps, never, appQuery).map((a) => (
              <Row
                key={a.pkg}
                title={a.label}
                subtitle={a.pkg}
                trailing={
                  <Switch
                    value={never.includes(a.pkg)}
                    onValueChange={(on) => changeNever(a.pkg, on)}
                    accessibilityLabel={`Never save from ${a.label}`}
                    trackColor={{ false: c.line, true: c.accent }}
                    thumbColor={never.includes(a.pkg) ? c.surface : c.muted}
                  />
                }
              />
            ))}
          </View>
        </Sheet>
      </Sheet>
      <Sheet visible={draft !== null} onClose={() => setDraft(null)} title={draft?.id ? 'Saved text' : 'New saved text'} doneLabel="Save" onDone={saveDraft}>
        {draft ? (
          <>
            <Field label="Name" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} error={draft.errors.name} placeholder="Home address" maxLength={40} />
            <Field
              label="Text"
              value={draft.text}
              onChangeText={(text) => setDraft({ ...draft, text })}
              error={draft.errors.text}
              hint="Up to 2,000 characters. A PIN or any number of 4 to 8 digits is never kept."
              multiline
              style={{ minHeight: 120, textAlignVertical: 'top', paddingVertical: space.md }}
            />
            <Text variant="meta" tone="muted">
              It stays until you delete it. It is kept only on this phone, with no backup, and is never shared with Nexus.
            </Text>
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const groupEdge = (c: ReturnType<typeof useTheme>['c']) => ({
  borderColor: c.line,
  borderLeftWidth: 1,
  borderRightWidth: 1,
  marginHorizontal: space.lg,
  backgroundColor: c.surface,
});

function GroupItem({ first, last, children }: { first: boolean; last: boolean; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View
      style={[
        { ...groupEdge(c), overflow: 'hidden' },
        first && { borderTopWidth: 1, borderTopLeftRadius: radius.group, borderTopRightRadius: radius.group },
        last && { borderBottomWidth: 1, borderBottomLeftRadius: radius.group, borderBottomRightRadius: radius.group },
      ]}
    >
      {children}
    </View>
  );
}

function GroupSeparator() {
  const { c } = useTheme();
  return (
    <View style={groupEdge(c)}>
      <View style={{ height: 1, backgroundColor: c.line, marginLeft: space.lg }} />
    </View>
  );
}
