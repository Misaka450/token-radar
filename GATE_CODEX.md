# R4 offline decision gate

Input: `../token-radar-01-kit/input/snapshot.json`, no network. The walk-forward cut is the median non-null live `listed_at`, `2024-07-08`, with 33 training and 34 test observations. The symbol set uses exact case and aggregates sibling TVL only when the symbol is non-null.

| sample set | nested LOO model | flat model | ratio | walk-forward model | flat model | ratio | result |
|---|---:|---:|---:|---:|---:|---:|---|
| raw 88 live comps | 3.2046 | 4.2001 | 0.7630 | 2.5011 | 4.0120 | 0.6234 | PASS |
| symbol-aggregated 88 | 3.2826 | 4.1403 | 0.7929 | 2.6323 | 4.0120 | 0.6559 | PASS |

All four hard gates are below 0.85, so implementation proceeded. The fitted full-sample coefficients are α=-1.2205, β_tvl-1=-0.4325 (β_tvl=0.5675), β_growth=0.0163, and β_chain=-0.2080. The fitted growth term was rejected by nested ablation; the chain term was retained because dropping it worsened LOO from ×3.2826 to ×3.6984. The deterministic hash-noise placebo has live weight 0 and is recorded as rejected.

Post-gate UI-only verification: the blind-test values remain DATA-driven and unchanged; the RADAR INTEGRITY badge now renders both comparisons and the retained-term count. Farm capital is a visible `$50 / $1K / $5K` segmented control in the integrity area and in the detail view. Negative-net tickets render `SKIP`, zero principal, and `ticket below pool economies`. Final dossier size is 483,679 bytes.

