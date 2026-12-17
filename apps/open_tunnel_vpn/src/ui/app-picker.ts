/**
 * Pure helpers for the "Apps outside the tunnel" picker. The stored value stays the package name
 * (`disallowedApps`), exactly as before; the list of installed apps comes from the firewall's `getAppRules`.
 */

export interface PickableApp {
  pkg: string;
  label: string;
}

export const PICKER_LIMIT = 30;

/** One entry per package (the first label wins), without the app itself, sorted by name. Does not mutate. */
export function pickableApps(rows: readonly PickableApp[], ownPackage: string): PickableApp[] {
  const seen = new Set<string>();
  const out: PickableApp[] = [];
  for (const row of rows) {
    if (typeof row.pkg !== 'string' || row.pkg.length === 0 || row.pkg === ownPackage || seen.has(row.pkg)) continue;
    seen.add(row.pkg);
    out.push({ pkg: row.pkg, label: typeof row.label === 'string' && row.label.length > 0 ? row.label : row.pkg });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.pkg.localeCompare(b.pkg));
}

/** Apps whose name or package contains the query (any case), minus ones already chosen, at most `limit`. */
export function filterPickable(
  apps: readonly PickableApp[],
  query: string,
  chosen: readonly string[],
  limit: number = PICKER_LIMIT,
): PickableApp[] {
  const q = query.trim().toLowerCase();
  const taken = new Set(chosen);
  return apps
    .filter((app) => !taken.has(app.pkg) && (q === '' || app.label.toLowerCase().includes(q) || app.pkg.toLowerCase().includes(q)))
    .slice(0, limit);
}

/** The name to show for a stored package: its label when the phone knows it, else the package. */
export function labelFor(apps: readonly PickableApp[], pkg: string): string | null {
  const found = apps.find((app) => app.pkg === pkg);
  return found !== undefined && found.label !== pkg ? found.label : null;
}
