# Wave 16: handoff (fuzzing every parser that reads outside data)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-16`, cut from `wave-15` at 672addc8.

## Method
For each parser, write a deterministic fuzz test:
- use a fixed seed and a small, dependency-free random generator in the test;
- generate a few thousand inputs by mutating real fixtures (flip, cut, repeat or insert bytes, splice two fixtures) and by generating from the grammar;
- assert that it never crashes with anything but its documented error;
- assert that it never takes more than a bounded time per input (count steps, or use a generous wall-clock limit);
- assert that its output keeps its invariants (lengths and caps, no NUL or control characters where text is shown, ids in range).

Every failure found becomes a minimal fixed regression test plus a fix. Keep the fuzz tests fast: they must stay under about 10 s per suite in `pnpm test` and the JVM harness. Run gate.sh after any Kotlin change.

## Parts (one builder each)
- **fz-inflow:** bank SMS and email parsers; Amounts; OtpDetector; ScamCheck; HtmlText and Email (MIME); the Gmail IMAP response parsing that is pure; Recurring.
- **fz-secrets:** Strongroom otpauth and migration protobuf; the CSV import; the vault format (TS and Kotlin); and the vault-api request bodies.
- **fz-net:** TunnelWall VPN Gate CSV, OpenVPN configs, base64 and lines; HomeNet mDNS, SSDP, UPnP XML and SOAP; the PTR name rules.
- **fz-content:**
  - PDF engine: the parse and save paths using hand-made PDFs, and redaction.
  - Nexus share intake classification and the Minutes, graph and receipt reply parsers.
  - AI hub Request parse and the Groq and Gemini reply parsing.
  - Deputy model tool-call parsing.
- **fz-links:** every app-link share row parser (the readers in Halo, Inflow, Nexus, Deputy and the Store's parseHealthRow); settings and backup imports (Deputy, HomeNet, Halo, TunnelWall, Sieve); Design Editor design files.

## Rulings
- The same rules as Waves 7-15.
- Never use `git stash`.

## Current state
- Started 2026-12-03.
- Ledger: `w16-ledger.md` in the scratchpad.

## PAUSED (2026-12-03, by the owner, usage limit)
- Merged into wave-16: fz-net, fz-links, fz-inflow, fz-content (all Black out fixes).
- Not merged: w16/fz-secrets (ends at 34cc178b, plus d9f8bc6e). Its security review of the phone host normalisation was stopped before it finished. On resume, re-run that review first, then merge.
- Then: full gates on wave-16, docs pass, close this handoff, bundle.
- Do not start new waves until the owner says so.

## Usage-limit rule (owner, 2026-12-03; applies to every wave from now on)
Before every agent launch, every merge batch and every phase boundary, read this session's limit status: `get_session` with no id, field `external_metadata.rate_limit_info`.
- **Continue** only while `status` is "allowed" and `isUsingOverage` is false.
- **Pause** on `status` "allowed_warning" or "rejected", or on `isUsingOverage` true. That covers both the five_hour and the seven_day limit, whichever applies.
  - Launch nothing new, and stop running agents.
  - Record the exact state here.
  - Schedule `send_later` for `resetsAt` plus 5 minutes, with the message: "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.
- **Resume:** paused on 2026-12-03 at about 01:45 UTC. Resumed at the owner's word at about 01:55 UTC. The limit status was allowed, five_hour, resetting 04:30 UTC, with no overage.

## Done (2026-12-03)

**Wave 16 is DONE.** Merged: fz-net, fz-links, fz-inflow, fz-content and fz-secrets. The pause noted above is resolved. Docs are in 273033fd.

Gates on wave-16:
- `pnpm -r test`: 0 failures.
- Typecheck: 0 errors.
- Release tests: 117/0.
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, 0 failures and stubcalls=0 in every module:

| Module | Tests |
|---|---|
| inflow | 1068 |
| strongroom | 733 |
| deputy | 546 |
| design | 333 |
| halo | 292 |
| ai-hub | 205 |
| open-tunnel | 167 |
| notch | 144 |
| clipboard | 131 |
| netlens | 121 |

**Most important fixes:**
- **PDF Black out leaks, now refused:**
  - malformed operands;
  - negative Tc;
  - Tz or scaled spacing;
  - q/Q inside BT;
  - inline images;
  - Type3.
- **Inflow:**
  - An OTP with a long amount and payee went to AI.
  - A bank regex stalled Gmail sync.
- **Strongroom:**
  - Phone and extension host rules now match (6,000 shared vectors).
  - Percent-decoding of non-ASCII hex.
- **TunnelWall:**
  - `remote` was read inside certificate blocks.
  - Junk relay rows.
- **Text sanitising:** about 10 places now drop lone surrogates and control, bidi or tag characters from cross-app rows and imports.

**Owner to-do before releasing Strongroom:** paste the official Unicode License v3 text (https://www.unicode.org/license.txt) into strongroom-vault `src/main/resources/idna-uts46.txt`, where the TODO is. It couldn't be fetched here, so no copy was written from memory.

## Next (for whoever resumes)
1. Follow the usage-limit rule above before every launch.
2. Wave 17 is the default under the owner's standing instruction: fuzz and property-test the remaining state machines. That covers:
   - Deputy's agent loop and schedules;
   - Nexus Meeting service state;
   - the Store install queue;
   - Inflow's Gmail sync state;
   - the TunnelWall connect, kill switch and failover machine;
   - the Electron main-process IPC (no Electron run).

   Same method as Waves 14-16: worktrees `w17/<part>`, no git stash, gate.sh after any Kotlin change.
