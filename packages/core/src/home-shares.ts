// Not exported from index.ts: the app bundle never needs it, and Metro then never resolves app-link-contract.
import { defineShare } from '@apps-hub/app-link-contract';

export interface WhoIsHomeRow {
  person: string;
  present: number;
  last_seen_at: number;
}

export const WHO_IS_HOME_SHARE = defineShare<WhoIsHomeRow>()({
  authority: 'com.haroon.netlens.applink',
  path: 'who_is_home',
  columns: { person: 'string', present: 'int', last_seen_at: 'long' },
  maxRows: 16,
  description: 'Who is home by the background check: the tag the owner gave a person, 1 when home, when last seen',
});

export interface NewDeviceRow {
  first_seen_at: number;
  label: string;
  acknowledged: number;
}

export const NEW_DEVICES_SHARE = defineShare<NewDeviceRow>()({
  authority: 'com.haroon.netlens.applink',
  path: 'new_devices',
  columns: { first_seen_at: 'long', label: 'string', acknowledged: 'int' },
  maxRows: 200,
  description: 'Devices the background check found new on the home Wi-Fi: when, a guess of what it is, 1 when the owner said it is theirs',
});

/** One row while 'Tell my other apps when I'm on my home Wi-Fi' and sharing are on; 1 only on the Wi-Fi connection HomeNet itself matched to the saved router. */
export interface HomeNowRow {
  on_home: number;
  since: number;
  checked_at: number;
}

export const HOME_NOW_SHARE = defineShare<HomeNowRow>()({
  authority: 'com.haroon.netlens.applink',
  path: 'home_now',
  columns: { on_home: 'int', since: 'long', checked_at: 'long' },
  maxRows: 1,
  description:
    "Whether the phone is on the owner's home Wi-Fi as HomeNet matched it (router address and router ID, no location): 1 or 0, since when, and when HomeNet last checked. Never the Wi-Fi name, an address, the gateway or the router ID.",
});

/** A check older than this answers 0 (fixtures/home-now.rules.json binds HomeNow.MAX_AGE_MS and TunnelWall's reader to it). */
export const HOME_NOW_MAX_AGE_MS = 30 * 60_000;
