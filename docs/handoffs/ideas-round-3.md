# Ideas round 3 — handoff

Date: 2026-11-25. Read-only research job: read `origin/main` (8631d144) and produce `docs/ideas/round-3.md`. Nothing is built.

## Where things are

- Reading tree: detached worktree of origin/main at `/home/user/apps-hub-wt/ideas-r3-main` (cloud container, not the Mac paths in the brief).
- Documents: branch `ideas/round-3` (local only, not pushed), worktree `/home/user/apps-hub-wt/ideas-r3-docs`.
- Reading ledger: `docs/ideas/round-3-ledger.md` (one record per reader, with the files each one read).

## Decisions and rulings

- Ruling: the job ran in a claude.ai cloud container, not on the owner's Mac. `~/.claude/CLAUDE.md`, the memory index (`MEMORY.md`) and `graft` do not exist here, so the owner's taste comes from the brief's section 1, CLAUDE.md, AGENTS.md and the last 150 commits; searches used ripgrep instead of graft. Cost if wrong: an idea may miss a memory rule the brief did not repeat.
- Ruling: 11 read-only reader agents ran at once (the parallel-agents skill caps live agents at 10). All were read-only with no shared files, so nothing could collide. Cost if wrong: none to the repo; slightly higher token use.
- Ruling: commits on `ideas/round-3` carry no Co-Authored-By or "Generated with" line (the owner's memory rule as quoted in the brief, which outranks the session's default attribution). Not pushed.
- The `ideas/round-3` branch differs from the session's default `claude/brave-einstein-hr6ype`; the brief names `ideas/round-3`, so the brief wins and nothing is pushed.

- Ruling: the score is computed on the smallest slice that ships (S=1, S–M=1.5, M=2, M–L=3, L=4), not the full version. Cost if wrong: large ideas with small first slices rank higher than their full cost suggests; the full effort is in each record.
- Ruling: the skeptic's fixes were applied as written; its proposed medicine re-arm was checked in code (InflowListener.kt:28, DigestAlarm.kt:70) and ranked first. Cost if wrong: if the owner chose on purpose to rely on the listener, P1 is a one-line revert.
- Ruling: P4 and P5 (Inflow export, Ask keywords) score 15 but were not in the skeptic's set; they are kept out of the top 10 for that reason.
- One reader (link matrix) wrongly reported quick edits as unbuilt; the lead checked and kept the Design Editor reader's finding.

## Current state (2026-11-25, done)

- [x] Worktrees created, origin fetched (main = 8631d144).
- [x] 11 readers returned; ledger written (`docs/ideas/round-3-ledger.md`).
- [x] Ideas scored and ranked; report `docs/ideas/round-3.md`.
- [x] Skeptic pass on top 15 (5 stand, 10 fixed, 0 dropped).
- [x] Path and symbol check: 149 paths resolve; the rest are symbols, runtime paths or proposed names; 40 symbols grepped present.
- [x] Committed on `ideas/round-3`, not pushed.

**Next step:** the owner picks ideas or a wave from section 7, and answers the open questions in section 8; then turn the pick into a build prompt.
