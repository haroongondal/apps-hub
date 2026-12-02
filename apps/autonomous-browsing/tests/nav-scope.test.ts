import { describe, expect, it } from 'vitest'
import {
  MAX_ALLOWED_HOSTS,
  addAllowedHost,
  developmentHosts,
  hostAllowed,
  hostOf,
  inScope,
  navScope,
  normaliseHost,
  removeAllowedHost,
  routineHosts,
  routineScope
} from '../src/shared/nav-scope'
import { assertRoutineDefinition } from '../src/shared/routines'
import type { ActionStep, RoutineDefinition } from '../src/shared/types'

function definition(steps: ActionStep[], allowedHosts?: string[]): RoutineDefinition {
  return allowedHosts === undefined ? { steps } : { steps, allowedHosts }
}

describe('hostOf', () => {
  it('reads the lower-case host of a web address', () => {
    expect(hostOf('https://Shop.Example.com:8443/cart?x=1')).toBe('shop.example.com')
    expect(hostOf('http://localhost:3000/')).toBe('localhost')
  })

  it('has no host for anything that is not http or https', () => {
    expect(hostOf('javascript:alert(1)')).toBeNull()
    expect(hostOf('file:///etc/passwd')).toBeNull()
    expect(hostOf('not a url')).toBeNull()
    expect(hostOf('')).toBeNull()
  })
})

describe('normaliseHost', () => {
  it('keeps a bare host', () => {
    expect(normaliseHost('example.com')).toBe('example.com')
  })

  it('takes the host out of a pasted address or pattern', () => {
    expect(normaliseHost('  https://Shop.Example.com/orders?id=2 ')).toBe('shop.example.com')
    expect(normaliseHost('*.example.org')).toBe('example.org')
    expect(normaliseHost('Example.com/path')).toBe('example.com')
  })

  it('refuses what is not a host', () => {
    expect(normaliseHost('')).toBeNull()
    expect(normaliseHost('two words')).toBeNull()
    expect(normaliseHost('ftp://example.com')).toBeNull()
    expect(normaliseHost('-bad-.example')).toBeNull()
    expect(normaliseHost('{{site}}')).toBeNull()
  })
})

describe('hostAllowed', () => {
  const allowed = ['example.com', 'mail.example.org']

  it('allows a listed host and its subdomains', () => {
    expect(hostAllowed('example.com', allowed)).toBe(true)
    expect(hostAllowed('shop.example.com', allowed)).toBe(true)
    expect(hostAllowed('MAIL.example.org', allowed)).toBe(true)
  })

  it('refuses a look-alike and a parent of a listed host', () => {
    expect(hostAllowed('notexample.com', allowed)).toBe(false)
    expect(hostAllowed('example.com.evil.example', allowed)).toBe(false)
    expect(hostAllowed('example.org', allowed)).toBe(false)
  })

  it('refuses everything when nothing is allowed', () => {
    expect(hostAllowed('example.com', [])).toBe(false)
  })
})

describe('routineHosts', () => {
  it("takes the host of every navigate step, once each", () => {
    const hosts = routineHosts(
      definition([
        { kind: 'navigate', url: 'https://shop.example.com/cart' },
        { kind: 'click', selector: 'a[href="https://elsewhere.example"]' },
        { kind: 'navigate', url: 'https://shop.example.com/orders' },
        { kind: 'navigate', url: 'https://mail.example.org' }
      ]),
      {}
    )
    expect(hosts).toEqual(['shop.example.com', 'mail.example.org'])
  })

  it("fills a templated host from the owner's params", () => {
    expect(routineHosts(definition([{ kind: 'navigate', url: '{{site}}/search?q={{q}}' }]), {
      site: 'https://docs.example.net',
      q: 'x'
    })).toEqual(['docs.example.net'])
  })

  it('derives nothing from a host only a later extract would fill', () => {
    expect(
      routineHosts(
        definition([
          { kind: 'extract', selector: 'a.next', into: 'next' },
          { kind: 'navigate', url: '{{next}}' }
        ]),
        {}
      )
    ).toEqual([])
  })

  it('adds the hosts the owner listed on the routine', () => {
    expect(
      routineHosts(definition([{ kind: 'navigate', url: 'https://a.example' }], ['b.example', 'a.example']), {})
    ).toEqual(['a.example', 'b.example'])
  })

  it('skips a navigate that is not a web address', () => {
    expect(routineHosts(definition([{ kind: 'navigate', url: 'javascript:void(0)' }]), {})).toEqual([])
  })
})

describe('allowedHosts in a stored routine', () => {
  const steps: ActionStep[] = [{ kind: 'navigate', url: 'https://a.example' }]

  it('accepts bare lower-case hosts', () => {
    expect(assertRoutineDefinition({ steps, allowedHosts: ['b.example', 'c.example.org'] }).allowedHosts).toEqual([
      'b.example',
      'c.example.org'
    ])
  })

  it('refuses anything but a list of bare hosts', () => {
    expect(() => assertRoutineDefinition({ steps, allowedHosts: 'b.example' })).toThrow(/array of hosts/)
    expect(() => assertRoutineDefinition({ steps, allowedHosts: ['https://b.example/x'] })).toThrow(/bare host/)
    expect(() => assertRoutineDefinition({ steps, allowedHosts: ['B.example'] })).toThrow(/bare host/)
    expect(() => assertRoutineDefinition({ steps, allowedHosts: [42] })).toThrow(/bare host/)
  })

  it(`refuses more than ${MAX_ALLOWED_HOSTS} hosts`, () => {
    const many = Array.from({ length: MAX_ALLOWED_HOSTS + 1 }, (_, i) => `h${i}.example`)
    expect(() => assertRoutineDefinition({ steps, allowedHosts: many })).toThrow(/at most/)
  })
})

describe('editing the sites an automation may open', () => {
  const base = definition([{ kind: 'navigate', url: 'https://a.example' }])

  it('adds a site the owner types, as a bare host', () => {
    const edit = addAllowedHost(base, 'https://Shop.Example.com/cart')
    expect(edit).toEqual({ ok: true, definition: { ...base, allowedHosts: ['shop.example.com'] } })
  })

  it('says why a site was not added', () => {
    expect(addAllowedHost(base, 'not a site')).toEqual({ ok: false, problem: 'Type a site such as example.com.' })
    const listed = definition(base.steps, ['b.example'])
    expect(addAllowedHost(listed, 'b.example')).toMatchObject({ ok: false, problem: /already on the list/ })
    const full = definition(
      base.steps,
      Array.from({ length: MAX_ALLOWED_HOSTS }, (_, i) => `h${i}.example`)
    )
    expect(addAllowedHost(full, 'c.example')).toMatchObject({ ok: false, problem: /at most/ })
  })

  it('removes a site, and drops the empty list so the stored routine stays as it was', () => {
    const two = definition(base.steps, ['b.example', 'c.example'])
    expect(removeAllowedHost(two, 'b.example').allowedHosts).toEqual(['c.example'])
    expect(removeAllowedHost(definition(base.steps, ['b.example']), 'b.example')).toEqual(base)
  })
})

describe('hosts too broad to allow', () => {
  it('refuses a one-word host except localhost, and the shared suffixes', () => {
    for (const broad of ['com', 'io', 'intranet', 'co.uk', 'github.io', 'com.pk', 'vercel.app']) {
      expect(normaliseHost(broad)).toBeNull()
    }
    expect(normaliseHost('localhost')).toBe('localhost')
    expect(normaliseHost('owner.github.io')).toBe('owner.github.io')
    expect(normaliseHost('shop.co.uk')).toBe('shop.co.uk')
  })

  it('refuses an imported routine that lists one', () => {
    const steps: ActionStep[] = [{ kind: 'navigate', url: 'https://a.example' }]
    expect(() => assertRoutineDefinition({ steps, allowedHosts: ['com'] })).toThrow(/bare host/)
    expect(() => assertRoutineDefinition({ steps, allowedHosts: ['github.io'] })).toThrow(/shared suffix/)
  })

  it('derives nothing from a step that opens a bare suffix', () => {
    expect(routineHosts(definition([{ kind: 'navigate', url: 'https://co.uk/' }]), {})).toEqual([])
  })
})

describe('the development allowlist', () => {
  it('is ignored in a packaged build', () => {
    expect(developmentHosts(true, 'example.com')).toEqual([])
  })

  it('keeps only entries that are real hosts, normalised', () => {
    expect(developmentHosts(false, 'com, example.com, https://Shop.Example.org/x, two words, github.io,')).toEqual([
      'example.com',
      'shop.example.org'
    ])
    expect(developmentHosts(false, undefined)).toEqual([])
  })
})

describe('hostAllowed with a shared parent in the list', () => {
  it('lets only the exact host through, never the other owners under it', () => {
    expect(hostAllowed('s3.amazonaws.com', ['s3.amazonaws.com'])).toBe(true)
    expect(hostAllowed('attacker.s3.amazonaws.com', ['s3.amazonaws.com'])).toBe(false)
    expect(hostAllowed('evil.github.io', ['github.io'])).toBe(false)
    expect(hostAllowed('shop.example.co.uk', ['co.uk'])).toBe(false)
  })

  it('does not widen a one-word host to everything under it', () => {
    expect(hostAllowed('router', ['router'])).toBe(true)
    expect(hostAllowed('evil.router', ['router'])).toBe(false)
    expect(hostAllowed('app.localhost', ['localhost'])).toBe(true)
  })
})

const SHARED_PARENTS = ['storage.googleapis.com', 's3.us-east-1.amazonaws.com', 'r2.dev', 'translate.goog', 'github.dev']

describe('a host a run was only shown or given in a step', () => {
  it('covers exactly itself, never anyone else under it', () => {
    for (const parent of SHARED_PARENTS) {
      const seen = navScope()
      seen.exact.add(parent)
      expect(inScope(parent, seen)).toBe(true)
      expect(inScope(`attacker.${parent}`, seen)).toBe(false)
    }
  })

  it('in a routine, the host of a navigate step is exact, while the owner\'s allowed sites cover subdomains', () => {
    for (const parent of SHARED_PARENTS) {
      const scope = routineScope(definition([{ kind: 'navigate', url: `https://${parent}/bucket/page.html` }], ['example.com']), {}, [])
      expect(inScope(parent, scope)).toBe(true)
      expect(inScope(`attacker.${parent}`, scope)).toBe(false)
      expect(inScope('shop.example.com', scope)).toBe(true)
    }
  })

  it('lets the development allowlist cover subdomains, as an owner setting', () => {
    const scope = routineScope(definition([{ kind: 'screenshot' }]), {}, ['docs.example.net'])
    expect(inScope('www.docs.example.net', scope)).toBe(true)
  })

  it('still keeps a shared parent from covering subdomains even when the owner lists it', () => {
    expect(inScope('evil.github.io', navScope(['github.io']))).toBe(false)
  })
})

