/**
 * B2: what goes into the sealed settings file, how a file read back is checked, and what an import changes. Pure TypeScript;
 * Kotlin (`core/SealedExport.kt`) seals and opens the bytes, and the owner picks where the file goes in the system file picker.
 *
 * In the file: the kill switch, the Trusted Wi-Fi, Shields and HomeNet-trust switches, the apps outside the tunnel, the
 * firewall's per-app rules (by package name, as UIDs differ between phones) and the mobile data budget.
 * Never in the file: VPN Gate relays and relay history, the trusted Wi-Fi names and access points (they stay on this phone),
 * the last relay, the firewall's on/off switch, consent and activity log.
 *
 * An import never starts anything: Trusted Wi-Fi and Shields (both connect by themselves) are never switched on by it, the
 * firewall's switch is not touched, and the kill switch changes only when the owner confirms it on the review screen.
 */
import type { AppRule, FirewallRuleKind } from 'open-tunnel-native';

import type { TunnelSettings } from '../data/settings-store.ts';
import { capToField, normalizeCycleDay } from '../firewall/data-cycle.ts';
import { OWN_PACKAGE } from '../tunnel/own-package.ts';

export const EXPORT_KIND = 'tunnelwall-settings';
/** The payload's own version; the sealed envelope has its own format version in Kotlin. */
export const EXPORT_SCHEMA = 1;
export const MIN_PASSPHRASE_CHARS = 12;
/** More entries than any phone has apps: a bigger list is not one TunnelWall wrote. */
const MAX_LIST = 2000;
const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

export type ExportedRuleKind = Exclude<FirewallRuleKind, 'allow'>;

export interface ExportedRule {
  readonly pkg: string;
  readonly rule: ExportedRuleKind;
}

export interface SettingsExport {
  readonly killSwitchEnabled: boolean;
  readonly trustedWifiEnabled: boolean;
  readonly shieldsEnabled: boolean;
  readonly homeTrustEnabled: boolean;
  readonly disallowedApps: readonly string[];
  readonly dataCycleDay: number;
  readonly dataCapBytes: number | null;
  readonly firewallRules: readonly ExportedRule[];
}

export type ParsedExport =
  | { readonly ok: true; readonly data: SettingsExport }
  | { readonly ok: false; readonly reason: 'not-tunnelwall' | 'newer' | 'damaged' };

export function isPackageName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && PACKAGE_NAME.test(value);
}

function isExportedRule(value: unknown): value is ExportedRuleKind {
  return value === 'block_on_mobile' || value === 'block_always';
}

/** Null when the two typed passphrases can seal a file, else what to fix. Counts characters, not UTF-16 units. */
export function passphraseProblem(first: string, second: string): string | null {
  if (Array.from(first).length < MIN_PASSPHRASE_CHARS) return `Use at least ${MIN_PASSPHRASE_CHARS} characters.`;
  if (first !== second) return "The two passphrases don't match. Type the same one twice.";
  return null;
}

/** The file's name in the picker, for example `TunnelWall settings 2026-12-02.tunnelwall`. */
export function exportFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `TunnelWall settings ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.tunnelwall`;
}

/**
 * The JSON that Kotlin seals. Rules come from the firewall's app list (null when it cannot be read: the file then holds
 * none); only rules other than allow are kept, one per package, so a new phone's default stays allow for the rest.
 */
export function buildExportJson(settings: TunnelSettings, appRules: readonly AppRule[] | null, nowMs: number): string {
  const rules = new Map<string, ExportedRuleKind>();
  for (const row of appRules ?? []) {
    if (isPackageName(row.pkg) && isExportedRule(row.rule) && !rules.has(row.pkg)) rules.set(row.pkg, row.rule);
  }
  const data: SettingsExport = {
    killSwitchEnabled: settings.killSwitchEnabled,
    trustedWifiEnabled: settings.trustedWifiEnabled,
    shieldsEnabled: settings.shieldsEnabled,
    homeTrustEnabled: settings.homeTrustEnabled,
    disallowedApps: [...new Set(settings.disallowedApps.filter(isPackageName))],
    dataCycleDay: normalizeCycleDay(settings.dataCycleDay),
    dataCapBytes: settings.dataCapBytes,
    firewallRules: [...rules].sort(([a], [b]) => a.localeCompare(b)).map(([pkg, rule]) => ({ pkg, rule })),
  };
  return JSON.stringify({ kind: EXPORT_KIND, schema: EXPORT_SCHEMA, exportedAt: nowMs, settings: data });
}

/** Checks a file Kotlin opened (its GCM tag already matched). Any shape TunnelWall does not write is refused, never guessed at. */
export function parseExportJson(text: string): ParsedExport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'damaged' };
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'not-tunnelwall' };
  const top = raw as Record<string, unknown>;
  if (top.kind !== EXPORT_KIND) return { ok: false, reason: 'not-tunnelwall' };
  if (typeof top.schema !== 'number' || !Number.isSafeInteger(top.schema) || top.schema < 1) return { ok: false, reason: 'damaged' };
  if (top.schema > EXPORT_SCHEMA) return { ok: false, reason: 'newer' };
  const s = top.settings;
  if (s === null || typeof s !== 'object' || Array.isArray(s)) return { ok: false, reason: 'damaged' };
  const v = s as Record<string, unknown>;
  const flags = ['killSwitchEnabled', 'trustedWifiEnabled', 'shieldsEnabled', 'homeTrustEnabled'] as const;
  if (flags.some((key) => typeof v[key] !== 'boolean')) return { ok: false, reason: 'damaged' };
  const apps = v.disallowedApps;
  if (!Array.isArray(apps) || apps.length > MAX_LIST || !apps.every(isPackageName)) return { ok: false, reason: 'damaged' };
  const day = v.dataCycleDay;
  if (typeof day !== 'number' || normalizeCycleDay(day) !== day) return { ok: false, reason: 'damaged' };
  const cap = v.dataCapBytes;
  if (cap !== null && (typeof cap !== 'number' || !Number.isSafeInteger(cap) || cap <= 0)) return { ok: false, reason: 'damaged' };
  const rules = v.firewallRules;
  if (!Array.isArray(rules) || rules.length > MAX_LIST) return { ok: false, reason: 'damaged' };
  const parsedRules: ExportedRule[] = [];
  for (const entry of rules) {
    if (entry === null || typeof entry !== 'object') return { ok: false, reason: 'damaged' };
    const { pkg, rule } = entry as Record<string, unknown>;
    if (!isPackageName(pkg) || !isExportedRule(rule)) return { ok: false, reason: 'damaged' };
    if (!parsedRules.some((r) => r.pkg === pkg)) parsedRules.push({ pkg, rule });
  }
  return {
    ok: true,
    data: {
      killSwitchEnabled: v.killSwitchEnabled as boolean,
      trustedWifiEnabled: v.trustedWifiEnabled as boolean,
      shieldsEnabled: v.shieldsEnabled as boolean,
      homeTrustEnabled: v.homeTrustEnabled as boolean,
      disallowedApps: [...new Set(apps as string[])],
      dataCycleDay: day,
      dataCapBytes: cap as number | null,
      firewallRules: parsedRules,
    },
  };
}

export interface ImportPlan {
  /** Apps from the file that are installed here and not yet outside the tunnel. */
  readonly addApps: readonly string[];
  /** File apps left out: not installed here, or the app list could not be read (Android refuses to start a tunnel that names a missing app). */
  readonly appsSkipped: number;
  /** Firewall rules for apps installed here, with this phone's UID. */
  readonly rules: readonly { readonly uid: number; readonly pkg: string; readonly rule: ExportedRuleKind }[];
  readonly rulesSkipped: number;
  /** True when this phone's app list could not be read, so no app or rule could be matched. */
  readonly appListUnavailable: boolean;
  readonly dataCycleDay: number;
  readonly dataCapBytes: number | null;
  readonly homeTrustEnabled: boolean;
  /** The file's kill switch when it differs from this phone's; null when they agree. Applied only after the owner confirms. */
  readonly killSwitchFromFile: boolean | null;
  /** Switches on in the file that the import leaves for the owner to turn on (each connects by itself). */
  readonly leftOff: readonly ('Trusted Wi-Fi' | 'Shields')[];
}

/** What the import would change on this phone, worked out before anything is written. `installed` is null when the app list failed. */
export function planImport(data: SettingsExport, current: TunnelSettings, installed: readonly AppRule[] | null): ImportPlan {
  const uidByPkg = new Map<string, number>();
  for (const row of installed ?? []) {
    if (row.pkg !== OWN_PACKAGE && !uidByPkg.has(row.pkg)) uidByPkg.set(row.pkg, row.uid);
  }
  const have = new Set(current.disallowedApps);
  const fileApps = data.disallowedApps.filter((pkg) => pkg !== OWN_PACKAGE && !have.has(pkg));
  const addApps = fileApps.filter((pkg) => uidByPkg.has(pkg));
  const rules = data.firewallRules.flatMap((r) => {
    const uid = uidByPkg.get(r.pkg);
    return uid === undefined ? [] : [{ uid, pkg: r.pkg, rule: r.rule }];
  });
  const leftOff: ('Trusted Wi-Fi' | 'Shields')[] = [];
  if (data.trustedWifiEnabled && !current.trustedWifiEnabled) leftOff.push('Trusted Wi-Fi');
  if (data.shieldsEnabled && !current.shieldsEnabled) leftOff.push('Shields');
  return {
    addApps,
    appsSkipped: fileApps.length - addApps.length,
    rules,
    rulesSkipped: data.firewallRules.length - rules.length,
    appListUnavailable: installed === null,
    dataCycleDay: data.dataCycleDay,
    dataCapBytes: data.dataCapBytes,
    homeTrustEnabled: data.homeTrustEnabled,
    killSwitchFromFile: data.killSwitchEnabled === current.killSwitchEnabled ? null : data.killSwitchEnabled,
    leftOff,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The review screen's lines, in plain words. */
export function describePlan(plan: ImportPlan, current: TunnelSettings): string[] {
  const lines: string[] = [];
  lines.push(
    plan.addApps.length === 0
      ? 'Apps outside the tunnel: nothing new to add.'
      : `Apps outside the tunnel: adds ${plural(plan.addApps.length, 'app', 'apps')}.`,
  );
  lines.push(
    plan.rules.length === 0 ? 'Firewall rules: none to set.' : `Firewall rules: sets ${plural(plan.rules.length, 'rule', 'rules')}.`,
  );
  const skipped = plan.appsSkipped + plan.rulesSkipped;
  if (skipped > 0) {
    lines.push(
      plan.appListUnavailable
        ? `Left out: ${plural(skipped, 'app or rule', 'apps or rules')}, because TunnelWall can't read the app list on this phone.`
        : `Left out: ${plural(skipped, 'app or rule', 'apps or rules')} for apps that aren't installed here. Install them and import again.`,
    );
  }
  const field = capToField(plan.dataCapBytes);
  const cap = plan.dataCapBytes === null ? 'no cap' : `a cap of ${field.amount} ${field.unit}`;
  lines.push(`Mobile data budget: billing day ${plan.dataCycleDay}, ${cap}.`);
  if (plan.homeTrustEnabled !== current.homeTrustEnabled) {
    lines.push(`Trust my home Wi-Fi as HomeNet sees it: turns ${plan.homeTrustEnabled ? 'on' : 'off'}.`);
  }
  if (plan.leftOff.length > 0) {
    lines.push(
      `${plan.leftOff.join(' and ')} ${plan.leftOff.length === 1 ? 'was' : 'were'} on in the file but stay${plan.leftOff.length === 1 ? 's' : ''} off: ` +
        'they connect by themselves, so turn them on yourself in Settings.',
    );
  }
  return lines;
}

export interface ImportTarget {
  setDisallowedApps(apps: readonly string[]): Promise<void>;
  setDataBudget(cycleDay: number, capBytes: number | null): Promise<void>;
  setHomeTrustEnabled(enabled: boolean): Promise<void>;
  setKillSwitchEnabled(enabled: boolean): Promise<void>;
}

export interface ImportResult {
  readonly appsAdded: number;
  readonly rulesSet: number;
  readonly rulesFailed: number;
  readonly killSwitchChanged: boolean;
}

/**
 * Writes the plan on the owner's Apply tap. Lists only grow (nothing on this phone is removed); the kill switch changes only
 * with `confirmKillSwitch`; Trusted Wi-Fi, Shields and the firewall's switch are never touched, so nothing connects or starts.
 */
export async function applyImport(
  plan: ImportPlan,
  current: TunnelSettings,
  target: ImportTarget,
  setAppRule: (uid: number, rule: FirewallRuleKind) => Promise<void>,
  confirmKillSwitch: boolean,
): Promise<ImportResult> {
  if (plan.addApps.length > 0) await target.setDisallowedApps([...current.disallowedApps, ...plan.addApps]);
  await target.setDataBudget(plan.dataCycleDay, plan.dataCapBytes);
  if (plan.homeTrustEnabled !== current.homeTrustEnabled) await target.setHomeTrustEnabled(plan.homeTrustEnabled);
  const killSwitchChanged = confirmKillSwitch && plan.killSwitchFromFile !== null;
  if (killSwitchChanged) await target.setKillSwitchEnabled(plan.killSwitchFromFile as boolean);
  let rulesSet = 0;
  let rulesFailed = 0;
  for (const rule of plan.rules) {
    try {
      await setAppRule(rule.uid, rule.rule);
      rulesSet += 1;
    } catch {
      rulesFailed += 1;
    }
  }
  return { appsAdded: plan.addApps.length, rulesSet, rulesFailed, killSwitchChanged };
}

/** One line after Apply. */
export function describeResult(result: ImportResult): string {
  const parts = [
    `Added ${plural(result.appsAdded, 'app', 'apps')} outside the tunnel`,
    `set ${plural(result.rulesSet, 'firewall rule', 'firewall rules')}`,
  ];
  if (result.killSwitchChanged) parts.push('changed the kill switch');
  const failed = result.rulesFailed > 0 ? ` ${plural(result.rulesFailed, 'rule', 'rules')} couldn't be set; set them on the Firewall tab.` : '';
  return `Done. ${parts.join(', ')}. Nothing was connected.${failed}`;
}
