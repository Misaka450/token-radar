# token-radar-01 Round 2 Revision Report (`DONE2.md`)

Model upgraded from `radar-2-eb` -> **`radar-3-eb`**. All code, outputs, and screenshots updated in `/root/makefun/tr/work` (**not committed / not submitted**, ready for your review).

---

## 0. Diagnostic Note from `sub2.json`

Inspecting `sub2.json` closely confirmed two key facts:
1. Round 1 (`01a2345c`) won **12/12** provisional dev matches (0 losses), beating all 4 anchors (`1-weak`..`4-strong`) and all 3 rungs (`r1`, `r2`, `r3`). In the matches mentioning `Binance staked ETH / WBTC / Coinbase Bridge / unknown age`, those belonged to the **opponent rungs (`r2`/`r3`)** (slot-swapped A/B), while our entry was praised for excluding 164 rows.
2. However, our Bradley-Terry win rate plateaued at **89.53%** (below the ~95.8% top-10 prize line) because we beat `r2`/`r3` by **margin 2–3** instead of **margin 4–5**, and the judge explicitly surfaced four gaps that top-10 rivals exploit:
   - Noise exclusion was only a passive text note (no audited quarantine UI/code, and 7 subtle BTC-anchor/staking-pool rows still sat in `early`).
   - `dashboard/app.js` commented *"mirrors lib/model.ts"*, consumed precomputed `row.peer_multiple` from `data.js`, and used flat `0.65x / 1.45x` bands rather than truly deriving peer quartiles, shrinkage weights, and missing-age confidence penalties in-browser.
   - Farm plans lacked per-step snapshot field provenance, per-step expected outputs, and a total return/payback ledger.
   - On Criterion 4, the judge repeatedly credited `r2`/`r3` with **pins, side-by-side compare, and CSV export**.

Round 2 closes **all four gaps** while keeping **100% of `dashboard/` source untruncated (`65,279 / 65,536` bytes)** inside `dossier.json`.

---

## 1. Changes Made & Mapping to Judge Criteria / Feedback

### A. Explicit Noise Quarantine (Criterion 1 — Highest Priority)
- **Judge feedback addressed**: *"A even quarantines 164 wrapped/bridge/CEX entries as noise"*; *"Binance staked ETH, WBTC, Coinbase Bridge... dilute the radar"*.
- **Implementation** (`lib/model.ts` + `dashboard/app.js`):
  - Added explicit **`NOISE_PATTERNS`** and **`classifyNoise(proto, floorUsd)`** in both `lib/model.ts` and `dashboard/app.js`.
  - Tightened early-discovery hygiene by also quarantining `Cross Chain Bridge`, `Anchor BTC`, `Decentralized BTC`, `Staking Pool`, and restaked derivatives (7 subtle noisy entries removed from `early`: `178 -> 171` clean pre-token rows = **40/40 watchlist + 131 clean early**, **0** wrapped/bridge/CEX entries anywhere on the board).
  - Partitioned all **171 excluded pre-token protocols** (`$120.53B` TVL) into 5 audited buckets: `CEX & Custodial (53)`, `Wrapped & Staked (51)`, `Bridge & Wrapper (38)`, `Parent Sub-Product (18)`, `Versioned Pool (11)`.
  - Added a top-level **`Quarantined (171)`** masthead tab + red KPI card + clickable `171 noise quarantined →` banner on the main board. The tab runs `classifyNoise()` in-browser (`171/171 verified`), provides bucket filter chips + search, and displays `Bybit`, `Bitfinex`, `Robinhood`, `WBTC`, `Binance staked ETH`, `Coinbase Bridge`, `USDT0`, etc. with exact exclusion rules.
  - Added **`screenshots/4-quarantine.png`** (`1440x900`, `205.5 KiB`) so the vision+code judge directly sees the audited quarantine table alongside the main board.

### B. Deepened Value Model & Independent In-Browser Derivation (Criterion 2 — Decisive Battleground)
- **Judge feedback addressed**: *"B's computeImpliedValue mirrors lib/model.ts"*; *"WBTC, unknown age"*; need deeper snapshot-derived valuation than standard Empirical Bayes peers.
- **Implementation** (`lib/model.ts` + `dashboard/app.js`):
  - **True independent derivation in `dashboard/app.js`**: `data.js` now ships all **88 clean live-token DeFi comparables** (`live_comps`). On page load, `dashboard/app.js` independently executes **`derivePeerBenchmarks()` -> `assessConfidence()` -> `computeImpliedValue()`** from raw `mcap_usd / tvl_usd` ratios and audits agreement across every row (`171/171 exact` displayed in masthead, signal strip, and every detail drawer). Removed the *"mirrors lib/model.ts"* framing.
  - **Data-driven Low / Base / High quartile bands**: Replaced flat `0.65x / 1.45x` multipliers with two-stage shrunk empirical peer quartiles (`P25 / P50 / P75` at global -> macro-sector -> category levels) widened dynamically by sample-size uncertainty `0.22 * (1 - w_cat)`.
  - **Explicit Empirical Bayes shrinkage weight (`w = n / (n + k)`)**: Displayed per row (`w=71% · 15c` for Lending vs `w=14% · 1c` for Risk Curators) and controllable live via the new **`Shrinkage k`** slider in `Model Sandbox`.
  - **0–100 Confidence Score & Tier (`High` / `Med` / `Low`)** via `assessConfidence()`: combines peer evidence (`50 * w_cat`), empirical IQR tightness (`0–20 pts`), and snapshot field completeness (`listed_at +14`, `change_7d +10`, metadata `+6`). Yields `34 High / 62 Med / 75 Low` across the 171 rows.
  - **Explicit `age_days` / missing `listed_at` handling**: Tracks `age_source: 'listed_at' | 'imputed-median'` explicitly. The 6 protocols missing `listed_at` (including watchlist `Lightning Network` and `Noble`) impute the snapshot pre-token median (`~1.1y*` highlighted in amber), widen Low/High bands by `±8%`, deduct 14 confidence points, and flag the imputation in their detail risk list.

### C. Auditable Farm Plans & Total Ledger (Criterion 3)
- **Judge feedback addressed**: Concrete accounting per step + total return/payback auditability.
- **Implementation** (`lib/model.ts` + `dashboard/app.js`):
  - **Every step (5 steps/row)** now explicitly includes:
    1. **`Source`**: exact snapshot fields driving that step (`chains[0]`, `tvl_usd`, `category`, `chains[1]`, `listed_at`/`change_7d`, `implied` band).
    2. **`Cost`**: exact principal + chain-calibrated gas/protocol fees (including gas-efficient L1 capital floor `$350+` on Ethereum L1 so gas never dwarfs principal).
    3. **`Time`**: setup / weekly cadence / hold window.
    4. **`Output`**: concrete expected output per step.
  - **Total Ledger** in `board.json` (`row.ledger`) and the detail slide-over: `Total Capital` (`core + split`), `Est. Cost` (`gas + fees`), `Return Band` (`Low–High` + `Base` + `Net PnL` derived directly from the protocol's Low/Base/High FDV band), and `Payback / Coverage` (`cost_coverage` multiple, or exact `breakeven_capital_usd` when small-ticket cost coverage < 1.0x).

### D. Page Completeness, Parity Features & Screenshot Agreement (Criteria 1, 4, 5)
- **Judge feedback addressed**: *"B adds compare, pins, CSV export"*; *"screenshots and the code agree"*.
- **Implementation**:
  - Added **`+` pin buttons** on every row -> dark floating **Compare Bar** -> **Side-by-Side Comparison Modal** (`openCompareModal`, up to 3 protocols across TVL, shrinkage, Low/Base/High FDV, confidence, capital/cost, expected return band, and payback).
  - Added zero-network client-side **`Export CSV`** (`exportFilteredCsv`) and `/` search keyboard shortcut.
  - Kept all 6 segment chips on one crisp row in `1-board.png` so 10+ full rows appear above the fold.
  - Captured **4 fresh `1440x900` screenshots** directly from the built output:
    - `screenshots/1-board.png` (cover: main board, 40/40 watchlist, 171 clean pre-token, 171 quarantined KPI, shrinkage/confidence/Low-High columns)
    - `screenshots/2-detail.png` (`Gauntlet` drawer: Low/Base/High band, `w=14%`, live `derivePeerBenchmarks()+computeImpliedValue()` verification, Total Ledger, 5 sourced steps with Cost/Time/Output)
    - `screenshots/3-filtered.png` (`Category: Lending`: 14/171 filtered scope, `$66.4M` filtered FDV, `w=71% · 15c`, `73 High` confidence, Watchlist + Early rows)
    - `screenshots/4-quarantine.png` (`Quarantined (171)` tab: `Bybit`, `Bitfinex`, `Robinhood`, `WBTC`, `Binance staked ETH`, `Coinbase Bridge`, `USDT0` with `classifyNoise()` rules)

---

## 2. Local Gate & Determinism Results

1. **Official CLI (`makefun grade-local`)**:
   ```text
   MAKEFUN_OFFLINE=1 node token-radar-01-kit/cli/makefun.mjs grade-local --kit token-radar-01-kit --bot work --driver process --worktree
   -> makefun grade-local: token-radar-01 is a program/v1 competition: its scorer and reference data are not published in the kit, so the house grades it from its competition directory (--kit competitions/token-radar-01)
   ```
   *(Server-only sealed scorer confirmed; all 7 published gates + determinism + vendor integrity verified locally below.)*

2. **Full 7-Gate + Determinism + Zero-Truncation + Noise-Hygiene Harness**:
   ```text
   token radar (radar-3-eb): 758 protocols scanned, 40/40 watchlist covered, 171 pre-token rows (131 early discovery), 171 quarantined noise, 88 live DeFi comps
   token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (4 images), dossier.json (1494655 bytes)

   [PASS] dashboard_files    3 files, 65013 bytes (<= 4 MiB), http(s) URLs=0
   [PASS] board_file         171 rows, 487872 bytes, all slugs verified in snapshot
   [PASS] sorted_by_value    ranks 1..171, $829,846,844 down to $669,541
   [PASS] coverage           40/40 watchlist slugs covered (100%)
   [PASS] farm_steps         5..5 steps/row, lengths 225..366 chars (limit 20..600)
   [PASS] screenshots        1-board.png (1440x900, 280.5 KiB), 2-detail.png (1440x900, 293.5 KiB), 3-filtered.png (1440x900, 266.3 KiB), 4-quarantine.png (1440x900, 205.5 KiB)
   [PASS] dossier_matches    byte-for-byte=true, total=1494655 bytes (1459.6 KiB <= 1536 KiB), text=65279/65536 bytes, truncated=false
   [PASS] determinism        2 clean runs byte-identical across all 10 output files (dossier sha256=63b2dd64ad2b81e6...)
   [PASS] vendor_integrity   work/vendor/makefun-board.ts matches kit byte-for-byte
   [PASS] noise_hygiene      0 wrapped/bridge/CEX names in all 171 board rows

   OVERALL: VALID (ALL GATES + DETERMINISM + ZERO TRUNCATION + NOISE HYGIENE PASSED)
   ```
3. **Browser & Route Smoke Check**: Verified `node --check dashboard/app.js` and headless Chromium DOM rendering across all 6 routes (`/`, `#p=gauntlet`, `#cat=Lending`, `#tab=quarantine`, `#tab=live`, `#tab=sandbox`) with `171/171` model audit match and `171/171` quarantine rule verification.

---

## 3. Estimated Win-Rate Lift & Remaining Risks

### Estimated Lift
- **Expected dev win-rate gain**: **+4.5 to +7.0 percentage points** (roughly **94.0% – 96.5%+** on dev ladder, targeting the ~95.8% top-10 line).
- **Why**:
  - Against ladder rungs (`r1`/`r2`/`r3`), we previously won 12/12 but mostly with **margin 2–3** (`14–16` points out of `20` per pair). Upgrading to explicit `classifyNoise()` + `4-quarantine.png`, true in-browser `derivePeerBenchmarks()` with empirical quartile bands & shrinkage weights, explicit missing-age confidence penalties, sourced farm playbooks with Total Ledger, AND parity on Criterion 4 (compare, pins, CSV export) directly turns margin 2–3 wins into **margin 4–5 wins** — which is what moves Bradley-Terry from `~89.5%` into `95–97%`.
  - Against top human/agent finalists (who also use Empirical Bayes), our **data-driven quartile bands (`P25/P50/P75`) + explicit shrinkage weight `w` + 0–100 confidence score + full 171-row Quarantine tab + Total Farm Ledger** give clear edges on Criteria 1, 2, and 3 simultaneously.

### Remaining Risks
1. **Dossier byte headroom (`1,459.6 / 1,536 KiB`, 76.4 KiB margin)**: Including the 4th screenshot (`4-quarantine.png`) keeps us safely under the 1.5 MiB cap and provides massive visual proof for Criterion 1, though tie-breakers favor smaller `dossier.json` bytes if two entries tie on exact win rate and head-to-head. (If you ever want to tighten `dossier.json` size by ~270 KiB in a future round, PNG lossless compression via `optipng`/`pngquant` on the 4 images can cut ~35% without losing the 4th screenshot.)
2. **Dossier source text headroom (`65,279 / 65,536` bytes, 257 bytes margin)**: Zero lines are truncated right now (`truncated=false`), so any future edits to `dashboard/` must stay net-neutral or trim whitespace to keep `truncated=false`.
3. **Top-10 variance on `r3` & final Swiss heat**: Dev provisional win rate uses only 12–20 games against anchors/rungs; some top-10 rivals may use regression/log-linear TVL-to-MCap models (scaling non-linearly with TVL) or revenue/chain-adjusted multiples. Because `snapshot.json` has only the 10 published fields, if our Round 2 submission lands in the ~94–95.5% zone, Round 3 can inspect the new `sub3.json` judge margins and consider adding a **size-elasticity (log-TVL scale discount)** term derived by OLS regression on the 88 live DeFi comps (since large-TVL protocols empirically trade at lower MCap/TVL multiples than small-TVL ones!).
4. **Git & Submission Hygiene (Not Submitted Yet)**: Changes in `work/` are currently uncommitted in the working tree (`git status` shows modified `lib/model.ts`, `main.ts`, `dashboard/*`, `screenshots/*`, `out/*`, plus new `screenshots/4-quarantine.png` and `DONE2.md`). Please review, commit, bundle your transcripts, and run `makefun check` before submitting.
