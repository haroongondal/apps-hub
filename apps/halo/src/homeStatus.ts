// Home's header line (ux-audit A2) and the one-line state under each Home row (A3). Pure, so it is tested without React.
import type { Settings, Status } from '../modules/halo-engine/src/index.ts';

export interface HomeLine {
  text: string;
  /** A2: Halo stopped though the lights are on; the screen offers "Restart Halo", which does the off and on itself. */
  restart: boolean;
}

/** A main switch says on only while Halo really runs: the phone may have closed it with the setting still on. */
export const switchOn = (enabled: boolean, running: boolean, starting: boolean): boolean => enabled && (running || starting);

export function statusLine(s: Pick<Status, 'running' | 'audio' | 'playingApp'>, enabled: boolean, setupDone: boolean, starting = false): HomeLine {
  if (!enabled) return { text: 'The lights are off.', restart: false };
  if (!setupDone) return { text: 'Finish setting up below to see the lights.', restart: false };
  if (!s.running) return starting ? { text: 'Halo is starting.', restart: false } : { text: 'Halo is not running.', restart: true };
  if (s.audio === 'blocked') return { text: 'Another visualizer app is using the audio. Close it to see the lights.', restart: false };
  if (s.playingApp !== null || s.audio === 'ok') return { text: 'Music is playing.', restart: false };
  return { text: 'Waiting for music.', restart: false };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A3: what each Home row's screen holds now, in one line, from the settings only. */
export function rowHints(s: Pick<Settings, 'edges' | 'rules' | 'links' | 'battery'>): { edges: string; rules: string; links: string; battery: string } {
  const edges = s.edges.auto ? 'Fitted to your screen by itself' : 'Corners set by you';
  const r = s.rules;
  const when = [r.fullscreen && 'full screen', r.calls && 'calls', r.batterySaver && 'battery saver', r.landscape && 'landscape', r.pocket && 'in a pocket'].filter(
    (x): x is string => typeof x === 'string',
  );
  const apps = r.apps.length > 0 ? `hidden in ${plural(r.apps.length, 'app', 'apps')}` : null;
  const parts = [when.length > 0 ? `Hidden during ${joinWords(when)}` : null, apps].filter((x): x is string => x !== null);
  const rules = parts.length === 0 ? 'Never hidden' : capital(parts.join(', '));
  const l = s.links;
  const on = [l.shieldPulse, l.waitingPulse, l.waitingAod, l.bubble, l.briefing].filter(Boolean).length;
  const links = on === 0 ? 'All off' : `${plural(on, 'link', 'links')} on`;
  const battery = !s.battery.enabled ? 'Off' : s.battery.unplugOn ? `Unplug alarm at ${s.battery.unplugAt}%` : 'On';
  return { edges, rules, links, battery };
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function joinWords(w: string[]): string {
  if (w.length <= 1) return w.join('');
  return `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`;
}
