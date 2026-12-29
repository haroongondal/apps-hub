import { z } from 'zod';

/** SHA-256 of the shared apps-hub release signing cert (~/.config/apps-hub/release.jks). Public; pinned by the store. */
export const SIGNING_CERT_SHA256 = 'e3af4a92b1e858ede650bf53521c9be86702036100b2dc07393a262748d0317d';

export const MANIFEST_PATH = 'manifest.json';

// Compiled into the Store so a tampered manifest cannot point an app's Install button at another package.
export const ANDROID_PACKAGES = {
  netlens: 'app.netlens',
  'open-tunnel': 'com.opentunnel.open_tunnel_vpn',
  'pdf-editor': 'com.haroon.pdfeditor',
  'design-editor': 'com.haroon.designeditor',
  store: 'com.haroon.store',
  deputy: 'com.haroon.deputy',
  strongroom: 'com.haroon.strongroom',
  inflow: 'com.haroon.inflow',
  clipboard: 'com.haroon.clipboard',
  halo: 'com.haroon.halo',
  notch: 'com.haroon.notch',
  'ai-hub': 'com.haroon.aihub',
} as const;

export function androidPackageFor(id: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(ANDROID_PACKAGES, id) ? ANDROID_PACKAGES[id as keyof typeof ANDROID_PACKAGES] : undefined;
}

const hex64 = z.string().regex(/^[0-9a-f]{64}$/, 'lowercase hex SHA-256');
const gitSha = z.string().regex(/^[0-9a-f]{40}$/, 'lowercase 40-hex git commit');

// Loose objects: a field this package does not know (written by a newer release tool) is kept on parse and on upsert, so
// a publish never wipes it; every known field is still checked as strictly as before.
export const AndroidReleaseSchema = z.looseObject({
  packageName: z.string().min(1),
  versionCode: z.number().int().positive(),
  versionName: z.string().min(1),
  minSdk: z.number().int().positive(),
  apkPath: z.string().min(1),
  sha256: hex64,
  signingCertSha256: hex64,
  sizeBytes: z.number().int().positive(),
  /** Full git sha the APK was built from. Absent on releases made before rollback support. */
  commit: gitSha.optional(),
  /** Set only on a rollback build: the published release it replaced. Absent otherwise; old readers drop it. */
  rolledBackFrom: z
    .object({ versionCode: z.number().int().positive(), versionName: z.string().min(1), commit: gitSha.optional() })
    .optional(),
});

export const IosReleaseSchema = z.looseObject({
  bundleId: z.string().min(1),
  buildNumber: z.string().regex(/^\d+$/),
  versionName: z.string().min(1),
  ipaPath: z.string().min(1),
  manifestPlistPath: z.string().min(1),
  sha256: hex64,
});

/** Longest one-line description the Store shows under an app's name. */
export const DESCRIPTION_MAX = 120;

/**
 * One plain-text line saying what an app does. Refused before trimming, so a description is always one visible line:
 * control and format characters (line breaks, tabs, bidi overrides, zero-width marks), surrogates, private-use and
 * unassigned code points, line and paragraph separators, every default-ignorable code point (Hangul fillers, the
 * grapheme joiner, variation selectors), the blank braille pattern U+2800, and more than three combining marks in a row
 * (Urdu and Arabic need at most a vowel mark and a shadda). The trimmed text must be 1 to DESCRIPTION_MAX characters.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\u3164]/u;
const STACKED_MARKS = /\p{M}{4,}/u;

export const DescriptionSchema = z
  .string()
  .refine((s) => !INVISIBLE.test(s), 'a description is one line of plain text, with no control or invisible characters')
  .refine((s) => !STACKED_MARKS.test(s), 'a description cannot stack more than three combining marks on one letter')
  .trim()
  .min(1, 'a description cannot be empty')
  .max(DESCRIPTION_MAX, `a description is at most ${DESCRIPTION_MAX} characters`);

export const StoreAppSchema = z.looseObject({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  /** What the app does, in one line. Absent on manifests written before Wave 29; an older Store drops it. */
  description: DescriptionSchema.optional(),
  iconUrl: z.url().optional(),
  changelog: z.string(),
  android: AndroidReleaseSchema.optional(),
  ios: IosReleaseSchema.optional(),
});

export const StoreManifestSchema = z.looseObject({
  schemaVersion: z.literal(1),
  generatedAt: z.iso.datetime(),
  // One entry per id, as upsertAndroidRelease writes it: a second one would be a row the release tool never updates.
  apps: z.array(StoreAppSchema).refine((apps) => new Set(apps.map((a) => a.id)).size === apps.length, 'an app id is listed twice'),
});

export type AndroidRelease = z.infer<typeof AndroidReleaseSchema>;
export type IosRelease = z.infer<typeof IosReleaseSchema>;
export type StoreApp = z.infer<typeof StoreAppSchema>;
export type StoreManifest = z.infer<typeof StoreManifestSchema>;

export function emptyManifest(now = new Date()): StoreManifest {
  return { schemaVersion: 1, generatedAt: now.toISOString(), apps: [] };
}

export function nextVersionCode(manifest: StoreManifest, appId: string): number {
  const current = manifest.apps.find((a) => a.id === appId)?.android?.versionCode ?? 1;
  return current + 1;
}

/** The version a person sees: every release gets a higher one. app.json starts a new line (2.1.0), each later release adds one to the last number. */
export function nextVersionName(manifest: StoreManifest, appId: string, appVersion: string): string {
  const parts = (version: string): [number, number, number] => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    if (!m) throw new Error(`${appId}: version "${version}" must be three numbers, like 2.1.0`);
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const wanted = parts(appVersion);
  const published = manifest.apps.find((a) => a.id === appId)?.android?.versionName;
  if (published === undefined) return appVersion;
  const last = parts(published);
  const ahead = wanted[0] - last[0] || wanted[1] - last[1] || wanted[2] - last[2];
  return ahead > 0 ? appVersion : `${last[0]}.${last[1]}.${last[2] + 1}`;
}

export function upsertAndroidRelease(
  manifest: StoreManifest,
  app: { id: string; name: string; changelog: string; description?: string },
  android: AndroidRelease,
  now = new Date(),
): StoreManifest {
  const existing = manifest.apps.find((a) => a.id === app.id);
  if (existing?.android && android.versionCode <= existing.android.versionCode) {
    throw new Error(`${app.id}: versionCode ${android.versionCode} must exceed published ${existing.android.versionCode}`);
  }
  // A release that brings no description keeps the published one (an undefined key must not erase it).
  const description = app.description ?? existing?.description;
  const updated: StoreApp = { ...existing, ...app, android, ...(description === undefined ? {} : { description }) };
  if (description === undefined) delete updated.description;
  const apps = existing ? manifest.apps.map((a) => (a.id === app.id ? updated : a)) : [...manifest.apps, updated];
  return StoreManifestSchema.parse({ ...manifest, generatedAt: now.toISOString(), apps });
}
