# token-radar-01 Delivery Summary (`DONE.md`)

## What Was Built & Changed

1. **Rule Audit (`NOTES.md`)**
   - Distilled `RULES.txt`, `competition.yaml`, and `input/README.md` into the 5 prioritized AI judge criteria, 7 hard gate checks, dossier byte caps, tie-break rules, and transcript/submission requirements.

2. **Empirical Bayes Valuation & Farm Engine (`lib/model.ts`, `main.ts`)**
   - Replaced starter's naive flat `0.25x` constant with **`radar-2-eb`**, a hierarchical Empirical Bayes peer-multiple model derived strictly from the snapshot's own **90 clean live-token DeFi comparables** (category median shrunk toward 4 macro-sector priors, shrunk toward the `0.234x` global live median, winsorized `[0.06x, 0.85x]`).
   - Added 4 transparent multiplicative factors: empirical `PeerMult(category)`, clamped 7-day TVL momentum `GrowthMult`, pre-token operating longevity `MaturityMult`, and logarithmic multi-chain reach `ChainMult` — zero hardcoded protocol names.
   - Tightened pre-token discovery hygiene: covers **100% of the 40-protocol watchlist** plus **138 clean early-discovery protocols (< $50M TVL)** = **178 ranked rows**, excluding CEXs, versioned pools, bridges, and wrapped/staked derivatives of already-trading assets (which starter accidentally mixed into early rows).
   - Replaced starter's generic boilerplate farm steps with **category- and chain-calibrated 5-step playbooks** (`Prep`, `Deploy`, `Diversify/Borrow/Volume/Compose/Utilize/Optimize/Trade`, `Cadence`, `Verify`), incorporating realistic chain-tier gas profiles (Ethereum L1 vs EVM L2 vs fast alt-L1) on both primary and secondary chains, capital sizing by TVL tier, hold windows by maturity/momentum, and illustrative 7% community allocation share estimates.

3. **Bespoke Static Dashboard (`dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js`)**
   - Pure static HTML/CSS/JS, zero frameworks, **zero `http://`/`https://` strings anywhere**, total source `64,355` bytes -> `dossier.json` text `64,621 / 65,536` bytes (**0 lines truncated** so the AI judge reads 100% of the code).
   - Institutional research UI: deep emerald-obsidian masthead with pure-CSS radar icon, KPI summary row that updates live on filters, clickable macro-sector FDV bar chart with empirical peer multiples, single-row quick-segment chips, search + category + chain + sort controls, sortable ranked table with `Watchlist` vs `Early` badges, per-row `Peer Mult` & `Farm Strategy` previews, dedicated `Live Comps (40)` benchmark tab, and interactive `Model Sandbox` with live rank-delta sliders.
   - Slide-over protocol detail drawer with 5-factor valuation waterfall, live in-browser verification against `board.json` via `computeImpliedValue()`, complete 5-step concrete farm playbook, and snapshot-backed risk flags + required DefiLlama caveat.

4. **Screenshots (`screenshots/`)**
   - Captured at exact `1440x900` via headless Chromium directly from the built output: `1-board.png` (241.3 KiB), `2-detail.png` (275.0 KiB), `3-filtered.png` (235.2 KiB). Total `dossier.json`: **1,066.6 KiB** (<= 1,536 KiB cap).

## Local Score / Gate Status

- **7/7 Gate Checks + Determinism + Vendor Integrity**: **ALL PASS (`VALID`)** (full output in `GRADE.md`).
- **AI Judge Win Rate**: Not available locally because `token-radar-01` runs its sealed scorer and `superbot` pairwise judge server-side after submission (`makefun grade-local` confirms server-only grading).

## Remaining Items Before You Submit (Not Submitted Yet)

1. **Repository / Source Bundle Init**: `work/` is currently a plain directory (no `.git` yet). Before submitting, decide whether to submit via a fresh public GitHub repo (created after `2026-11-14T10:00:00Z`, with `.makefun/owner.json` if needed and live make.fun badges in `README.md`) or via a source bundle (`makefun init --license MIT --keypair wallet.json` in a fresh repo).
2. **Transcripts & Pre-Submit Check**: Bundle your recorded agent session transcripts with `makefun bundle` (redacting any personal info with `--redact`) and run `makefun check --kit ../token-radar-01-kit --repo <repo> --transcripts transcripts.tar.gz` before submitting.
3. **Optional Iteration After 1st Dev Submission**: Remember you have 10 total submissions (5/day). Once the first dev submission returns its provisional Bradley-Terry win rate and judge reasons against the 4 anchors + 3 ladder rungs, you can inspect any judge critique and iterate cleanly.
