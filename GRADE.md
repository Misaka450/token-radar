# Local Grade & Gate Verification Report

## 1. Official CLI (`makefun.mjs grade-local`)

Command:
```bash
MAKEFUN_OFFLINE=1 node /root/makefun/tr/token-radar-01-kit/cli/makefun.mjs grade-local \
  --kit /root/makefun/tr/token-radar-01-kit \
  --bot /root/makefun/tr/work --driver process --worktree
```

Output:
```text
makefun grade-local: token-radar-01 is a program/v1 competition: its scorer and reference data are not published in the kit, so the house grades it from its competition directory (--kit competitions/token-radar-01)
```

*(Confirmed against `RULES.txt` lines 193 & 222: this competition keeps the sealed scorer and AI judge on the server; local dev win rate is assigned only after submission.)*

## 2. Full 7-Gate + Determinism + Vendor Verification (Local Harness)

Executed `main.ts` twice from `/root/makefun/tr/token-radar-01-kit/input/snapshot.json` into two clean output directories, rebuilt `dossier.json` using the kit's unmodified `starter/vendor/makefun-board.ts`, and checked all seven published gate criteria from `RULES.txt` / `competition.yaml`:

```text
=== TOKEN-RADAR-01 LOCAL GATE VERIFICATION ===
token radar (radar-2-eb): 758 protocols scanned, 40/40 watchlist covered, 178 pre-token rows (138 early discovery), 90 live DeFi comps
token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (3 images), dossier.json (1092177 bytes)

[PASS] dashboard_files    3 files, 64355 bytes (<= 4 MiB), zero http(s) URLs
[PASS] board_file         178 rows, 328296 bytes, all slugs verified in snapshot
[PASS] sorted_by_value    ranks 1..178, $791,262,321 down to $663,146
[PASS] coverage           40/40 watchlist slugs covered (100%)
[PASS] farm_steps         5..5 steps/row, lengths 160..266 chars (limit 20..600)
[PASS] screenshots        1-board.png (1440x900, 241.3 KiB), 2-detail.png (1440x900, 275.0 KiB), 3-filtered.png (1440x900, 235.2 KiB)
[PASS] dossier_matches    byte-for-byte match=true, total=1092177 bytes (1066.6 KiB <= 1536 KiB), text=64621/65536 bytes, truncated=false
[PASS] determinism        2 clean runs byte-identical across all 9 output files
[PASS] vendor_integrity   work/vendor/makefun-board.ts matches kit byte-for-byte

OVERALL: VALID (7/7 gate checks + determinism + vendor integrity PASSED)
```

## 3. Visual & Responsive Audit

- `screenshots/1-board.png` (`1440x900`, 241.3 KiB): Cover image — dark emerald-obsidian masthead, KPI cards, interactive sector bar chart, single-row segment chips, full search/category/chain/sort controls, and 8+ ranked rows visible above the fold.
- `screenshots/2-detail.png` (`1440x900`, 275.0 KiB): Protocol detail slide-over (`Gauntlet`) — complete 5-factor valuation waterfall, live in-browser self-verification line matching `board.json`, farm summary strip, all 5 concrete steps with cost & time unclipped, and risk/caveat notes.
- `screenshots/3-filtered.png` (`1440x900`, 235.2 KiB): Filtered view (`Category: Lending`) — active filter state (`14 of 178 shown`, `Reset filters`), recomputed filtered KPIs (`$66.1M` FDV, `$547.4M` TVL), and both `Watchlist` and `Early` rows cleanly distinguished.
- Mobile responsive check (`390x844`): verified clean stacking, 2x2 KPI grid, wrapping metadata, and zero horizontal clipping.
