# token-radar-01 Rules, Gate & Judging Notes

Compiled from `token-radar-01-kit/RULES.txt`, `competition.yaml`, `input/README.md`, and `starter/`.

## 1. Competition Mechanism & What the AI Judge Sees

- **Format**: Pairwise Bradley-Terry win-rate competition judged by an AI model (`superbot`, reasoning effort high, up to 12,100 output tokens per verdict). No numeric rubric score; every match compares Entry A vs Entry B in both slot orders (A/B and B/A) with a margin from 1 to 5.
- **Dev ladder**: Valid entries play 1 game against each of 4 fixed house anchors (`1-weak` 0.014, `2-plain` [starter] 0.593, `3-mid` 0.782, `4-strong` 1.081), then 8 adaptive games against the 7-member ladder (`r1` 1.565, `r2` 2.310, `r3` 3.253), plus 2 extra rounds (8 games) if the entry's upper confidence bound reaches the money-place line.
- **Final heat**: Top 40 screened by dev ladder -> 3 Swiss rounds -> boundary racing -> 12-entry round-robin playoff + 3 extra games for top 2 -> top 5 held up to 60 min for finalist review.
- **Tie-breaks**: Win rate -> playoff head-to-head -> **smaller `dossier.json` bytes** -> earlier receipt.
- **CRITICAL: What the judge reads**:
  - The judge **only** receives `/output/dossier.json`:
    1. `images`: the 3 screenshots in `screenshots/` (first by filename is the public cover image).
    2. `text`: the source code of files under `dashboard/` (`.html`, `.css`, `.js`, `.json`, `.mjs`, `.svg`, `.md`, `.txt`), capped at **65,536 UTF-8 bytes**.
  - The judge does **not** directly read `main.ts`, `lib/model.ts`, or `board.json`. Therefore:
    - All `dashboard/` source files combined must stay comfortably **under 64 KB** so zero lines are truncated in `dossier.json`.
    - `dashboard/app.js` must visibly implement and verify the exact same valuation model and farm-plan derivation used by `lib/model.ts` (and use clear, descriptive function names, since the judge is instructed: *"When you speak of code, name the function; quote no more than a few words of it"*).

## 2. Judge Criteria (Strict Priority Order)

The judge walks these 5 criteria in order and decides on the first clear difference (unless a later criterion differs by much more):

1. **A working radar**: Covers 100% of the snapshot's watchlist (40/40), ranks pre-token protocols by a clearly stated implied value, and **screenshots and code agree** (no fake/hardcoded UI screens without real data/code). Watchlist is the floor, never the ceiling.
2. **The value model**: Implied value derives strictly from snapshot figures (TVL, 7-day growth, pre-token age/longevity, live-token peer multiples, chains — **never** a hardcoded list of protocol names). Cleanly separates live-token protocols from pre-token ones.
3. **Farm plans**: Every protocol's plan gives concrete, actionable steps with **what they cost** and **how long they take** — not generic slogans.
4. **The dashboard as a page**: Sortable, filterable, readable at a glance, with a working detail view for every protocol.
5. **It looks made**: Deliberate palette, consistent spacing, readable typography — bespoke static craft, not a pasted framework.

## 3. Hard Gate Checks (Any Failure = `Valid: 0`, Not Judged, $0 Prize)

The server runs `main.ts` twice (Node 22, stdlib only, no network, 1 CPU, 1024 MB RAM, 64 procs, 120s timeout). Both runs must produce **byte-identical** outputs.

| # | Gate Row | Hard Requirements / Failure Modes |
|---|----------|-----------------------------------|
| 1 | `dashboard_files` | `/output/dashboard/` contains `index.html`, at least one `.css`, and at least one `.js`. Max 400 files, max 4 MiB total. Plain regular files only (`^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$`), no dot-directories, no symlinks. **No network**: zero `http://` or `https://` in any HTML attribute (including `<a href>`), `<style>` body, inline `<script>` import, CSS file, or JS `import`/`export from`/`require`/dynamic `import()`. (Visible text & comments may contain URLs, but safest to avoid unnecessary URLs.) |
| 2 | `board_file` | `/output/board.json` is UTF-8 JSON `{ rows: [...] }` (or array), 100–4,000 rows, max 8 MiB. Each row has `slug` (1–128 chars, no whitespace, unique, must exist in `snapshot.json`), non-empty `name`, positive integer `rank`, positive integer `implied_value_usd` (<= 1e14), and `farm_steps` array. No invented slugs. |
| 3 | `sorted_by_value` | `rank` values are strictly `1..N` with no duplicates/gaps. `implied_value_usd` must be non-increasing as `rank` increases (rank 1 = highest). Refused if all rows share the same `implied_value_usd`. |
| 4 | `coverage` | 100% of `snapshot.watchlist` (all 40 slugs) must appear in `board.json`. |
| 5 | `farm_steps` | Every row's `farm_steps` has 3–12 strings; each trimmed string is **20–600 characters**. |
| 6 | `screenshots` | `/output/screenshots/` has 3–4 regular PNG or JPEG files (plain names, dot-files skipped). Each file <= **512 KiB** (keep ~200–350 KB so 3 images + base64 stay well below the 1.5 MiB dossier cap!). Pixel dimensions: **long side <= 1440**, **short side >= 800** (exact `1440x900` is ideal). |
| 7 | `dossier_matches` | `/output/dossier.json` must be byte-for-byte identical to `buildDossier('/output', { text_max_bytes: 65536 })` using `vendor/makefun-board.ts` (copied unchanged from kit), and total `dossier.json` <= **1.5 MiB** (`1,572,864` bytes; note base64 inflates binary PNGs by ~33%). |

## 4. Snapshot & Domain Rules (`input/README.md`)

- `snapshot.json`: `as_of: 2026-11-14`, `floor_usd: 50,000,000`, `758` protocols (>= $5M TVL), `40` watchlist slugs.
- Each protocol has exactly 10 fields: `slug`, `name`, `category`, `chains`, `tvl_usd`, `change_7d`, `mcap_usd`, `listed_at`, `gecko_id`, `symbol`.
- Watchlist definition: `tvl_usd >= 50M`, `gecko_id === null && symbol === null`, no `parentProtocol`, category not in `{Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX}`, name does not end in version marker (`V2`, `v2`, `2.0`), no whole word `wrapped`/`staked`/`staking`, and does not start with an exchange name (`Binance`, `Coinbase`, `Bybit`, `Kraken`, `Bitget`, `OKX`, `Bitfinex`, `Gemini`).
- **Required phrasing caveat**: DefiLlama's record is not proof of token non-existence — always say *"records no token"* / *"no token on record"*, never claim absolute certainty that a protocol has no token, and frame implied value as a model estimate, not a price or guarantee.
- **No external network / no hardcoded names**: All rankings, multiples, and farm plans must derive dynamically from `snapshot.json` alone.

## 5. Submission, Transcripts & Disqualification Risks (For Human Handoff)

- **Determinism**: Two runs in a fresh container with no network must write byte-identical outputs (never embed `Date.now()` or random IDs in outputs).
- **License & ownership**: Repository must carry an OSI-approved license (MIT already in `LICENSE`), be created after `2026-11-14T10:00:00Z`, and not duplicate another entrant's file snapshot.
- **Keep `vendor/makefun-board.ts` unchanged**: Must match kit byte-for-byte.
- **Submission limits**: Max 5 submissions/UTC day, 10 total. Do **not** submit automatically; hand back to owner for review.
- **Transcripts**: When owner submits, upload real recorded agent session transcripts (passing `thinking_reproduces >= 30%`, `thinking_revised >= 2`, `thinking_turns >= 5`, `transcripts_run_record`, `thinking_own_work`), with personal details redacted cleanly.
- **Local grading note**: `makefun grade-local` reports that `token-radar-01` keeps its sealed scorer server-side; local validation combines `makefun check` (pre-submit checks) plus our local 7-gate + determinism + visual verification harness.
