# R4 implementation handoff

Implemented the fitted valuation core in `lib/model.ts` and synchronized the browser recomputation in `dashboard/app.js`.

- Added deterministic Huber-IRLS ridge fitting, six iterations, δ=1.5 and λ=8.
- Removed the old ratio clamp and replaced it with residual clipping at [-3, 3].
- Added exact-case sibling-TV​​L aggregation, including null-mcap sibling pools such as AAVE.
- Reworked peer bands as residual-space hierarchical empirical-Bayes bands with k_sec=6 and k_cat=10.
- Added nested LOO, fixed-cut walk-forward, expanding walk-forward, matched flat baselines, sample-set metadata, and hash-noise rejection metadata.
- Added eight-step L2 IRLS token odds. Odds are displayed as an auxiliary column and never enter implied FDV.
- Updated farm capital defaults to $500 / $1,000 / $2,500 according to gas and pool size, and added visible $250 / $1K / $5K dashboard switching that recomputes ledger values.
- Preserved all requested public identifiers and the 169-row board / 40-row watchlist / 173-row quarantine shape.

Verification from the final run:

- `diff -r g1 g2`: clean; generation is byte-for-byte deterministic.
- Board: 169 rows, 40 watchlist rows, 173 quarantined rows, 88 live comps.
- Top five are High confidence.
- Dashboard source: 63,370 bytes across the three files, under 64,200.
- `dossier.json`: 483,679 bytes, under 580,000, with no truncation output.
- `node --check dashboard/app.js`: passed.

Follow-up fixes:

- C2 Value now interpolates `DATA.holdout.blind_tests` for LOO and walk-forward results plus `${terms_improved}/${terms_total}` and the noise-control verdict.
- Replaced the Farm capital dropdown with visible `$50 / $1K / $5K` segmented buttons in RADAR INTEGRITY; the detail slide-over repeats the control so both board and detail captures expose it.
- Negative-net farm tickets now have zero recorded principal, display `SKIP`, and carry `ticket below pool economies`; positive-net tickets are unchanged.
- Re-rendered all four screenshots with the capital control visible; the detail capture keeps the control open while the first protocol detail is displayed.

Final correction pass:

- Restored the hard-required first capital tier to `$250`; default remains `$1K`.
- C2 now computes four live gate ratios from `DATA.holdout.blind_tests` (duplicating the raw and symbol-aggregated values supplied by the snapshot) and displays the compact, complete line `LOO ×3.28 vs ×4.14 · WF ×2.63 vs ×4.01 · beats flat 0.25 on 4/4 gates` with a green check.
- The C2 card spans the integrity strip and no longer applies ellipsis truncation. Visual inspection of both refreshed board and detail screenshots confirms `$250`, green `✓`, and no `...`.
- Final `diff -r g1 g2` is clean and `node --check dashboard/app.js` passes.

