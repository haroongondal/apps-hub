// Deep imports keep the filter compiler out of the worker bundle: a picked item is stored as text and as plain data, with no recompile.
import { storedCosmetic } from '@apps-hub/sieve-core/src/page.ts';
import { addHideFilter, parsePick, type Pick } from '@apps-hub/sieve-core/src/picker.ts';
import { validateSettings } from '@apps-hub/sieve-core/src/settings.ts';
import { withSettingsLock } from './lock.ts';

const store = ({ host, selector }: Pick): Promise<void> =>
  withSettingsLock(async () => {
    const { settings, myCosmetic } = await chrome.storage.local.get(['settings', 'myCosmetic']);
    const s = validateSettings(settings);
    const mine = storedCosmetic(myCosmetic);
    const had = Object.hasOwn(mine.hide, host) ? mine.hide[host] : [];
    await chrome.storage.local.set({
      settings: { ...s, blocking: { ...s.blocking, myFilters: addHideFilter(s.blocking.myFilters, host, selector) } },
      myCosmetic: { ...mine, hide: { ...mine.hide, [host]: had.includes(selector) ? had : [...had, selector] } },
    });
  });

// A pick in a private window never reaches disk (as Downloads keeps private windows' links off its list): it lives in session
// storage, is applied to private tabs only (inject.ts), and is dropped when the last private window closes.
export const PRIVATE_PICKS = 'privateCosmetic';

const storePrivate = ({ host, selector }: Pick): Promise<void> =>
  withSettingsLock(async () => {
    const mine = storedCosmetic((await chrome.storage.session.get(PRIVATE_PICKS))[PRIVATE_PICKS]);
    const had = Object.hasOwn(mine.hide, host) ? mine.hide[host] : [];
    await chrome.storage.session.set({ [PRIVATE_PICKS]: { ...mine, hide: { ...mine.hide, [host]: had.includes(selector) ? had : [...had, selector] } } });
  });

export async function onWindowRemoved(): Promise<void> {
  const left = await chrome.windows.getAll();
  if (!left.some((w) => w.incognito)) await chrome.storage.session.remove(PRIVATE_PICKS);
}

export function onMessage(message: unknown, sender: chrome.runtime.MessageSender, respond: (reply: { ok: boolean }) => void): boolean {
  if ((message as { type?: unknown } | null)?.type !== 'pick') return false;
  const pick = parsePick(message, sender.url);
  if (pick === null || sender.tab?.id === undefined || sender.documentId === undefined) {
    respond({ ok: false });
    return false;
  }
  const target = { tabId: sender.tab.id, documentIds: [sender.documentId] };
  // store() takes the settings lock, so two quick picks, or a pick during a save, never undo each other.
  (sender.tab.incognito ? storePrivate(pick) : store(pick))
    .then(() => chrome.scripting.insertCSS({ target, css: `${pick.selector}{display:none!important}`, origin: 'USER' }))
    .then(
      () => respond({ ok: true }),
      (e) => {
        console.error('Sieve could not block the picked item', e);
        respond({ ok: false });
      },
    );
  return true;
}
