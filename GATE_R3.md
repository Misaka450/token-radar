# R3 Decision Gate Report (`GATE_R3.md`)

- **Script**: `/root/.hermes/cache/scratch/r3check/gate.mjs`
- **Dataset**: `token-radar-01-kit/input/snapshot.json` (`as_of = 2026-04-17`, **88** live-token DeFi comparables matching `isLiveCompEligible`)
- **Metric**: `exp(median |ln(pred / actual)|)` (geometric median multiplicative error)

---

## 1. Leave-One-Out (LOO, n = 88) Gate Result

| Model | Formula | LOO `exp(median \|ln(pred/actual)\|)` | Geo Mean Err | Median Signed Bias | Within 2× | Within 3× |
|---|---|---:|---:|---:|---:|---:|
| **Our model (`radar-3-eb`)** | `TVL × peer_multiple × growth × maturity × chain` (LOO `derivePeerBenchmarks`) | **×4.71** (`4.7080`) | ×5.74 | `1.000×` | 21.6% | 35.2% |
| **Starter flat baseline (`radar-1`)** | `TVL × 0.25 × growth(0.5) × maturity(0.6+0.4)` | **×4.44** (`4.4436`) | ×5.26 | `0.841×` | 31.8% | 37.5% |

- **Ratio (`ours / starter`)**: `4.7080 / 4.4436 = 1.0595` (+5.95% worse than flat baseline)
- **Threshold**: `≤ 0.9000` (must beat flat baseline by at least 10%)
- **GATE VERDICT**: **FAIL (NO-GO on "×a vs ×b" comparison)**

*(Note: Why flat 0.25 scored ×4.44 on LOO: across the 88 live comps, the raw `mcap/tvl` median is `0.2515`—almost identical to starter's `0.25`—while 53 of 88 comps fall outside `[0.06, 0.85]` (`22 < 0.06`, `31 > 0.85`) and `mcap/tvl` exhibits strong TVL size-elasticity. By contrast, on chronological walk-forward (`n = 34`, cutoff `2024-07-08`), our model scores `×4.03` vs starter `×4.92` (`ratio = 0.8179`), and on expanding walk-forward `×4.30` vs `×4.92` (`ratio = 0.8726`), with our LOO median signed bias at `1.000×` vs starter `0.841×`. However, the gate rule is strictly defined on LOO, so we do NOT exhibit the flat-baseline comparison.)*

---

## 2. LOO Term-Retention Ablation (n = 88)

| Variant | LOO `exp(median \|ln(pred/actual)\|)` | Delta vs Full | Effect of Term |
|---|---:|---:|---|
| **Full model** (`peer × growth × maturity × chain`) | **×4.71** (`4.7080`) | — | baseline |
| Drop `growth` (`growth_weight = 0`) | **×4.73** (`4.7258`) | `+0.0179` | **improves** held-out error |
| Drop `maturity` (`maturity_floor = 1, range = 0`) | **×5.05** (`5.0547`) | `+0.3467` | **improves** held-out error |
| Drop `chain` (`chain_weight = 0`) | **×4.78** (`4.7785`) | `+0.0705` | **improves** held-out error |
| Peer-only (drop all 3 multipliers) | **×4.78** (`4.7764`) | `+0.0685` | combined terms improve error |

- **Terms improving held-out LOO error**: **3 / 3** (`growth`, `maturity`, `chain` all reduce LOO median error).

---

## 3. Binding Implementation Decision for R3

Per Opus's decision gate rule:
1. **Forbidden**: Do NOT display any `"×a vs ×b"` comparison against the flat `TVL × 0.25` starter formula anywhere on the page, detail drawer, or Ledger tab.
2. **Integrity Strip C2 line**: Use the gate-fallback text:
   `Peer multiples from {88} traded tokens; computeImpliedValue() reads no names; ablation: {3}/3 terms improve held-out error`
3. **`backtestHoldout()` & Ledger proof table**: Compute and display the live **LOO held-out & term-ablation table** (Full model, −Growth, −Maturity, −Chain, Peer-only, plus median signed bias `1.00×` and `✓ matches` verification against `data.js` expected values computed in `lib/model.ts`), without any starter comparison.
4. **R4 Priority**: Fitting weights + TVL size-elasticity (and removing the tight `[0.06, 0.85]` ratio clamp) should be top priority for R4.
