import { fillTemplate } from './template'
import type { RoutineDefinition } from './types'

export const MAX_ALLOWED_HOSTS = 20

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const HOST_SHAPE = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})*$`)

// Shared parents where unrelated owners each hold a subdomain. One-word hosts are
// refused by the dot rule; these are the common multi-part ones.
export const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'ne.jp', 'or.jp', 'co.in', 'co.za', 'co.kr',
  'com.br', 'com.cn', 'com.mx', 'com.tr', 'com.sg', 'com.hk', 'com.pk', 'org.pk', 'net.pk', 'edu.pk', 'gov.pk',
  'com.sa', 'com.eg', 'com.ae', 'co.ae',
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app',
  'firebaseapp.com', 'herokuapp.com', 'appspot.com', 'blogspot.com', 'cloudfront.net',
  'azurewebsites.net', 's3.amazonaws.com', 'onrender.com', 'fly.dev', 'glitch.me', 'repl.co', 'ngrok.io'
])

export function isAllowableHost(host: string): boolean {
  if (!HOST_SHAPE.test(host)) return false
  if (!host.includes('.') && host !== 'localhost') return false
  return !PUBLIC_SUFFIXES.has(host)
}

export function hostOf(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.hostname === '') return null
  return parsed.hostname.toLowerCase()
}

// What the owner types may be a whole address or a "*." pattern; only a bare host is kept.
export function normaliseHost(raw: string): string | null {
  const text = raw.trim().toLowerCase().replace(/^\*\./, '')
  if (text === '') return null
  const host = hostOf(text.includes('://') ? text : `https://${text}`)
  if (host === null || !isAllowableHost(host)) return null
  return host
}

export function developmentHosts(packaged: boolean, raw: string | undefined): string[] {
  if (packaged || !raw) return []
  const hosts = new Set<string>()
  for (const entry of raw.split(',')) {
    const host = normaliseHost(entry)
    if (host !== null) hosts.add(host)
  }
  return [...hosts]
}

// For entries the owner chose (allowedHosts, the development allowlist): each covers its
// subdomains too, unless it is a shared parent, which covers itself only.
export function hostAllowed(host: string, allowed: Iterable<string>): boolean {
  const target = host.toLowerCase()
  for (const entry of allowed) {
    if (target === entry) return true
    if (target.endsWith(`.${entry}`) && isAllowableHost(entry)) return true
  }
  return false
}

// Filled from the caller's params only: a value a page put into an extract must
// never be able to name a host the run is then allowed to visit.
export function routineHosts(definition: RoutineDefinition, params: Record<string, string>): string[] {
  const hosts = new Set<string>()
  for (const step of definition.steps) {
    if (step.kind !== 'navigate') continue
    const url = fillTemplate(step.url, params)
    const host = hostOf(url)
    if (host !== null && isAllowableHost(host)) hosts.add(host)
  }
  for (const entry of definition.allowedHosts ?? []) hosts.add(entry)
  return [...hosts]
}

// Where a run may go. A host it was only shown, or that a step names, is `exact`: no list
// of shared parents is ever complete (storage.googleapis.com, r2.dev, github.dev), so only
// the owner's own entries in `wide` cover subdomains.
export interface NavScope {
  exact: Set<string>
  wide: Set<string>
}

export function navScope(wide: Iterable<string> = []): NavScope {
  return { exact: new Set(), wide: new Set(wide) }
}

export function inScope(host: string, scope: NavScope): boolean {
  const target = host.toLowerCase()
  return scope.exact.has(target) || hostAllowed(target, scope.wide)
}

export function routineScope(
  definition: RoutineDefinition,
  params: Record<string, string>,
  extraHosts: readonly string[]
): NavScope {
  const scope = navScope([...(definition.allowedHosts ?? []), ...extraHosts])
  for (const host of routineHosts({ steps: definition.steps }, params)) scope.exact.add(host)
  return scope
}

export type HostEdit = { ok: true; definition: RoutineDefinition } | { ok: false; problem: string }

export function addAllowedHost(definition: RoutineDefinition, raw: string): HostEdit {
  const host = normaliseHost(raw)
  if (host === null) return { ok: false, problem: 'Type a site such as example.com.' }
  const listed = definition.allowedHosts ?? []
  if (listed.includes(host)) return { ok: false, problem: `${host} is already on the list.` }
  if (listed.length >= MAX_ALLOWED_HOSTS) {
    return { ok: false, problem: `An automation can list at most ${MAX_ALLOWED_HOSTS} extra sites.` }
  }
  return { ok: true, definition: { ...definition, allowedHosts: [...listed, host] } }
}

export function removeAllowedHost(definition: RoutineDefinition, host: string): RoutineDefinition {
  const remaining = (definition.allowedHosts ?? []).filter((listed) => listed !== host)
  if (remaining.length > 0) return { ...definition, allowedHosts: remaining }
  const { allowedHosts: _dropped, ...rest } = definition
  return rest
}
