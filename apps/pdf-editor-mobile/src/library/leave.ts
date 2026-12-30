// A link from outside (the widget, a launcher shortcut, Jarvis) that leads to a tab closes every screen above the tabs. A screen that holds something
// unsaved says so here, and app/+native-intent.ts asks it before the link goes on. Back closes the screen in front alone, so it asks only that one.

/** Whether the screen may close. It asks the owner itself. */
export type MayClose = () => Promise<boolean>;

interface Holder {
  mayClose: MayClose;
  onBack: () => boolean;
  words?: string;
}
const holding = new Set<Holder>();

/** For as long as something is unsaved. `onBack`: whether Back asks it now; a screen with a Back of its own leaves it out. Two with the same `words` are one question. Returns the release. */
export function holdOpen(mayClose: MayClose, onBack = () => false, words?: string): () => void {
  const holder = { mayClose, onBack, words };
  holding.add(holder);
  return () => {
    holding.delete(holder);
  };
}

// expo-router puts these on top of what is open. Any other link counts as one to a tab, so a new one asks rather than loses something.
const ON_TOP = ['meeting', 'scan/capture', 'share', 'item'];

export const closesScreens = (link: string): boolean =>
  !ON_TOP.includes(
    link
      .replace(/^(?:[a-z]+:)?\/*/i, '')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, ''),
  );

let asking: Promise<boolean> | null = null;

function ask(holders: readonly Holder[]): Promise<boolean> {
  const all = async () => {
    const asked = new Set<string>();
    for (const { mayClose, words } of holders) {
      if (words !== undefined && asked.has(words)) continue;
      if (!(await mayClose())) return false;
      if (words !== undefined) asked.add(words);
    }
    return true;
  };
  asking = all().finally(() => {
    asking = null;
  });
  return asking;
}

// shortcut: a link that comes while Back's question is open shares it too, so a second screen below with something typed is not asked; ask the rest when that happens to anyone.
/** The link to follow, or '' to stay. Links that come while a question is open share its answer. */
export async function followLink(link: string): Promise<string> {
  if (!closesScreens(link)) return link;
  return (await (asking ?? ask([...holding]))) ? link : '';
}

/** Whether Back may close the screen in front. False also while a question is open: its answer decides. */
export const mayGoBack = async (): Promise<boolean> => !asking && ask([...holding].filter((h) => h.onBack()));
