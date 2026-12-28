/** The parts of expo-secure-store the signature needs; signature.ts gives the real ones, tests a fake. */
export interface Vault {
  canUseBiometricAuthentication(): boolean;
  getItemAsync(key: string, options: VaultOptions): Promise<string | null>;
  setItemAsync(key: string, value: string, options: VaultOptions): Promise<void>;
  deleteItemAsync(key: string, options: VaultOptions): Promise<void>;
}
interface VaultOptions {
  keychainService: string;
  requireAuthentication?: boolean;
  authenticationPrompt?: string;
}

/** Says only that there is a signature, because looking at the locked value itself asks for the fingerprint. */
export interface Marker {
  exists(): boolean;
  set(): void;
  clear(): void;
}

const NAME = 'nexus_signature';
// A phone key of its own that works once per fingerprint: Android voids it when the phone's fingerprints change, and nothing else is on it.
const PLACE = { keychainService: NAME };
const locked = (authenticationPrompt: string) => ({ ...PLACE, requireAuthentication: true, authenticationPrompt });

const MAX_PNG = 2_000_000;
const NO_FINGERPRINT = 'Add a fingerprint in Android settings, then try again.';

// The storage's own errors are for programmers and name its insides; the owner reads what happened and what to do.
function plain(err: unknown, what: 'Not signed' | 'Not saved'): Error {
  const said = err instanceof Error ? err.message : String(err);
  if (/lockout/i.test(said)) return new Error(`${what}. Too many tries. Wait a minute, then try again.`);
  if (/biometrics (are )?(currently )?enrolled|hardware|unsupported|update is required/i.test(said)) return new Error(`${what}. ${NO_FINGERPRINT}`);
  return new Error(`${what}. Your fingerprint is needed. Try again.`);
}

export type SignatureStore = ReturnType<typeof signatureStore>;

/** The one saved signature, a PNG in base64. It is opened with the fingerprint every time and never kept open here. */
export function signatureStore({ vault, marker }: { vault: Vault; marker: Marker }) {
  const forget = async () => {
    await vault.deleteItemAsync(NAME, PLACE);
    marker.clear();
  };
  return {
    saved: () => marker.exists(),

    /** Asks for the fingerprint; a refused one keeps the signature there was. */
    async save(png: string): Promise<void> {
      if (!png.startsWith('iVBORw0KGgo') || png.length > MAX_PNG) throw new Error('Not saved. The drawing could not be read. Clear it and draw it again.');
      if (!vault.canUseBiometricAuthentication()) throw new Error(`Not saved. ${NO_FINGERPRINT}`);
      await vault.setItemAsync(NAME, png, locked('Save your signature')).catch((err: unknown) => {
        throw plain(err, 'Not saved');
      });
      marker.set();
    },

    /** Asks for the fingerprint. Null when it can never be opened again, because the phone's fingerprints changed. */
    async open(): Promise<string | null> {
      const png = await vault.getItemAsync(NAME, locked('Put your signature here')).catch((err: unknown) => {
        throw plain(err, 'Not signed');
      });
      if (png === null) await forget().catch(() => undefined); // unreadable either way; saving a new one writes over it
      return png;
    },

    async remove(): Promise<void> {
      await forget().catch(() => {
        throw new Error('The signature could not be deleted and is still on this phone. Try again.');
      });
    },
  };
}
