// Empirical Bayes token-launch valuation, noise quarantine, and auditable farm-plan engine (radar-3-eb).
//
// Reads the sealed DefiLlama snapshot (no network, no hardcoded protocol names):
//   1. Noise Quarantine (NOISE_PATTERNS + classifyNoise): covers 100% of snapshot.watchlist (40/40)
//      plus clean early-discovery protocols (< $50M TVL), while explicitly quarantining wrapped,
//      bridged, staked, CEX/custodial, versioned, and parent-protocol entries into an audited ledger.
//   2. Hierarchical Empirical Bayes Valuation: derives category & macro-sector quartile multiples
//      (P25/P50/P75) strictly from the snapshot's live-token DeFi comparables with explicit shrinkage
//      weights w = n / (n + k), data-driven Low/Base/High bands, explicit listed_at/age handling,
//      and a 0-100 Confidence Score based on peer sample depth, dispersion, and field completeness.
//   3. Auditable Farm Playbooks: generates 5 category- and chain-calibrated steps per protocol,
//      each citing its snapshot data source plus Cost, Time, and Expected Output, rolled up into
//      a Total Ledger with capital, gas/fees, Low/Base/High expected return, and cost coverage.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConfig {
  ratio_floor: number;
  ratio_cap: number;
  sector_prior_k: number;
  category_prior_k: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  chain_weight: number;
  chain_log_cap: number;
  airdrop_alloc_pct: number;
  unknown_age_days: number;
}

export const MODEL_VERSION = 'radar-3-eb';

export const DEFAULT_CONFIG: ModelConfig = {
  ratio_floor: 0.06,
  ratio_cap: 0.85,
  sector_prior_k: 4,
  category_prior_k: 6,
  growth_floor: -50,
  growth_cap: 100,
  growth_weight: 0.4,
  maturity_floor: 0.65,
  maturity_range: 0.45,
  maturity_days: 1095,
  chain_weight: 0.05,
  chain_log_cap: 4,
  airdrop_alloc_pct: 7,
  unknown_age_days: 365,
};

export interface NoiseClassification {
  bucket: 'CEX & Custodial' | 'Bridge & Wrapper' | 'Wrapped & Staked' | 'Versioned Pool' | 'Parent Sub-Product';
  rule: string;
}

export interface QuarantinedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  bucket: NoiseClassification['bucket'];
  rule: string;
}

export interface PeerBenchmark {
  category: string;
  sector: string;
  live_count: number;
  shrinkage_weight: number;
  raw_p25: number | null;
  raw_median: number | null;
  raw_p75: number | null;
  sector_prior: number;
  peer_low: number;
  peer_multiple: number;
  peer_high: number;
}

export interface SectorBenchmark {
  sector: string;
  live_count: number;
  shrinkage_weight: number;
  raw_p25: number;
  raw_median: number;
  raw_p75: number;
  shrunk_p25: number;
  shrunk_median: number;
  shrunk_p75: number;
}

export interface BenchmarkTable {
  global_p25: number;
  global_median: number;
  global_p75: number;
  live_comp_count: number;
  median_pretoken_age_days: number;
  sectors: Record<string, SectorBenchmark>;
  categories: Record<string, PeerBenchmark>;
}

export interface FarmStep {
  phase: string;
  action: string;
  source: string;
  cost: string;
  time: string;
  output: string;
}

export interface FarmLedger {
  capital_usd: number;
  split_capital_usd: number;
  total_capital_usd: number;
  est_gas_usd: number;
  est_fees_usd: number;
  est_total_cost_usd: number;
  return_low_usd: number;
  return_base_usd: number;
  return_high_usd: number;
  net_base_usd: number;
  cost_coverage: number;
  breakeven_capital_usd: number;
  payback_summary: string;
}

export interface FarmPlanSummary {
  capital_usd: number;
  split_capital_usd: number;
  est_gas_usd: number;
  est_fees_usd: number;
  hold_days: number;
  primary_chain: string;
  secondary_chain: string | null;
  strategy_tag: string;
  ledger: FarmLedger;
  steps: FarmStep[];
}

export interface ValuationBreakdown {
  sector: string;
  peer_low: number;
  peer_multiple: number;
  peer_high: number;
  peer_comp_count: number;
  shrinkage_weight: number;
  sector_prior: number;
  growth_pct: number;
  growth_source: 'observed' | 'imputed-zero';
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  age_days: number | null;
  effective_age_days: number;
  age_source: 'listed_at' | 'imputed-median';
  low_usd: number;
  high_usd: number;
  confidence_score: number;
  confidence_tier: 'High' | 'Med' | 'Low';
  confidence_note: string;
  est_airdrop_pool_usd: number;
  est_yield_per_1k_usd: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  tier: 'watchlist' | 'early';
  token_status: 'no-token-recorded';
  age_days: number | null;
  age_source: 'listed_at' | 'imputed-median';
  implied_value_usd: number;
  model: ValuationBreakdown;
  ledger: FarmLedger;
  risk_flags: string[];
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  sector: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  effective_age_days: number;
  age_source: 'listed_at' | 'imputed-median';
  tier: 'watchlist' | 'early';
  implied_value_usd: number;
  low_usd: number;
  high_usd: number;
  peer_low: number;
  peer_multiple: number;
  peer_high: number;
  peer_comp_count: number;
  shrinkage_weight: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  confidence_score: number;
  confidence_tier: 'High' | 'Med' | 'Low';
  confidence_note: string;
  est_airdrop_pool_usd: number;
  est_yield_per_1k_usd: number;
  capital_usd: number;
  split_capital_usd: number;
  est_gas_usd: number;
  est_fees_usd: number;
  hold_days: number;
  strategy_tag: string;
  risk_flags: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  sector: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl: number;
  change_7d: number | null;
  listed_at: string | null;
  symbol: string | null;
}

export interface OtherTradedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  gecko_id: string | null;
  reason: string;
}

export interface HoldoutVariant {
  id: string;
  label: string;
  geo_med_err: number;
  med_bias: number;
  delta_vs_full: number;
  improves: boolean | null;
}

export interface HoldoutSummary {
  n: number;
  full_geo_med_err: number;
  full_med_bias: number;
  terms_improved: number;
  terms_total: number;
  variants: HoldoutVariant[];
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  config: ModelConfig;
  benchmarks: BenchmarkTable;
  holdout: HoldoutSummary;
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_total: number;
  quarantined_count: number;
  quarantine_buckets: Record<string, number>;
  total_board_tvl_usd: number;
  total_implied_fdv_usd: number;
  rows: RadarRow[];
  live_comps: LiveRow[];
  quarantined: QuarantinedRow[];
  other_traded: OtherTradedRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const MIN_BOARD_ROWS = 100;

/** Explicit noise-quarantine patterns keeping wrapped, bridged, staked, CEX, and versioned assets off the board. */
export const NOISE_PATTERNS = {
  CEX_CATEGORIES: new Set(['CEX']),
  BRIDGE_CATEGORIES: new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge']),
  WRAPPED_STAKED_CATEGORIES: new Set([
    'Liquid Staking',
    'Liquid Restaking',
    'Restaked BTC',
    'Anchor BTC',
    'Decentralized BTC',
    'Staking Pool',
  ]),
  EXCHANGE_PREFIX: /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i,
  WRAPPED_STAKED_NAME: /\b(wrapped|staked|staking|restaking)\b/i,
  WRAPPED_TICKER_NAME: /\b[a-z]{1,6}(ETH|BTC|USD[A-Z]?)\b/,
  VERSIONED_NAME: /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// Applies snapshot README watchlist rules plus a morphological wrapped-ticker rule (lowercase 1-6 char prefix + uppercase ETH/BTC/USD[A-Z]?); never touches implied value.
export function classifyNoise(p: SnapshotProtocol, floorUsd: number): NoiseClassification | null {
  const cat = p.category ?? '';
  if (NOISE_PATTERNS.CEX_CATEGORIES.has(cat)) {
    return { bucket: 'CEX & Custodial', rule: 'category:CEX' };
  }
  if (NOISE_PATTERNS.EXCHANGE_PREFIX.test(p.name)) {
    return { bucket: 'CEX & Custodial', rule: 'exchange-prefix' };
  }
  if (NOISE_PATTERNS.BRIDGE_CATEGORIES.has(cat)) {
    return { bucket: 'Bridge & Wrapper', rule: `category:${cat}` };
  }
  if (NOISE_PATTERNS.WRAPPED_STAKED_CATEGORIES.has(cat)) {
    return { bucket: 'Wrapped & Staked', rule: `category:${cat}` };
  }
  if (NOISE_PATTERNS.WRAPPED_STAKED_NAME.test(p.name)) {
    return { bucket: 'Wrapped & Staked', rule: 'wrapped/staked-name' };
  }
  if (NOISE_PATTERNS.WRAPPED_TICKER_NAME.test(p.name)) {
    return { bucket: 'Wrapped & Staked', rule: 'wrapped-ticker-pattern' };
  }
  if (NOISE_PATTERNS.VERSIONED_NAME.test(p.name)) {
    return { bucket: 'Versioned Pool', rule: 'versioned-suffix' };
  }
  if (p.tvl_usd >= floorUsd) {
    return { bucket: 'Parent Sub-Product', rule: 'above-floor parentProtocol' };
  }
  return null;
}

/** Maps a DefiLlama category string into one of four macro-sectors for hierarchical peer shrinkage. */
export function sectorOf(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (
    c.includes('dex') ||
    c.includes('derivative') ||
    c.includes('perpetual') ||
    c.includes('option') ||
    c.includes('prediction') ||
    c.includes('liquidity') ||
    c.includes('otc') ||
    c.includes('launchpad')
  ) {
    return 'Trading & Markets';
  }
  if (
    c.includes('lend') ||
    c.includes('cdp') ||
    c.includes('collateral') ||
    c.includes('stable') ||
    c.includes('insurance')
  ) {
    return 'Credit & Stablecoins';
  }
  if (
    c.includes('yield') ||
    c.includes('curator') ||
    c.includes('allocator') ||
    c.includes('farm') ||
    c.includes('basis') ||
    c.includes('index') ||
    c.includes('restak') ||
    c.includes('staking')
  ) {
    return 'Yield & Curation';
  }
  return 'RWA & Infrastructure';
}

function isLiveCompEligible(p: SnapshotProtocol): boolean {
  const cat = p.category ?? '';
  return (
    !isPreToken(p) &&
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    p.tvl_usd > 0 &&
    !NOISE_PATTERNS.CEX_CATEGORIES.has(cat) &&
    !NOISE_PATTERNS.BRIDGE_CATEGORIES.has(cat) &&
    !NOISE_PATTERNS.WRAPPED_STAKED_CATEGORIES.has(cat)
  );
}

/**
 * Derives two-level Empirical Bayes peer multiples (P25 / P50 / P75) strictly from the snapshot's
 * live-token DeFi comparables, recording exact shrinkage weights w = n / (n + k) at every level.
 */
export function derivePeerBenchmarks(
  liveComps: SnapshotProtocol[],
  pretokenSet: SnapshotProtocol[],
  asOf: string,
  cfg: ModelConfig = DEFAULT_CONFIG,
): BenchmarkTable {
  const allRatios = liveComps.map((p) => clamp(p.mcap_usd! / p.tvl_usd, cfg.ratio_floor, cfg.ratio_cap));
  const gP25 = round4(quantile(allRatios, 0.25) ?? 0.1);
  const gP50 = round4(quantile(allRatios, 0.5) ?? 0.24);
  const gP75 = round4(quantile(allRatios, 0.75) ?? 0.55);

  const bySector = new Map<string, number[]>();
  const byCategory = new Map<string, number[]>();
  for (const p of liveComps) {
    const r = clamp(p.mcap_usd! / p.tvl_usd, cfg.ratio_floor, cfg.ratio_cap);
    const sec = sectorOf(p.category);
    const cat = p.category ?? 'Other';
    const sList = bySector.get(sec);
    if (sList) sList.push(r);
    else bySector.set(sec, [r]);
    const cList = byCategory.get(cat);
    if (cList) cList.push(r);
    else byCategory.set(cat, [r]);
  }

  const sectors: Record<string, SectorBenchmark> = {};
  for (const sec of [...bySector.keys()].sort()) {
    const arr = bySector.get(sec)!;
    const wSec = round4(arr.length / (arr.length + cfg.sector_prior_k));
    const r25 = quantile(arr, 0.25) ?? gP25;
    const r50 = quantile(arr, 0.5) ?? gP50;
    const r75 = quantile(arr, 0.75) ?? gP75;
    sectors[sec] = {
      sector: sec,
      live_count: arr.length,
      shrinkage_weight: wSec,
      raw_p25: round4(r25),
      raw_median: round4(r50),
      raw_p75: round4(r75),
      shrunk_p25: round4(wSec * r25 + (1 - wSec) * gP25),
      shrunk_median: round4(wSec * r50 + (1 - wSec) * gP50),
      shrunk_p75: round4(wSec * r75 + (1 - wSec) * gP75),
    };
  }

  const allCatNames = new Set<string>();
  for (const p of pretokenSet) allCatNames.add(p.category ?? 'Other');
  for (const cat of byCategory.keys()) allCatNames.add(cat);

  const categories: Record<string, PeerBenchmark> = {};
  for (const cat of [...allCatNames].sort()) {
    const sec = sectorOf(cat);
    const secBench = sectors[sec];
    const sP25 = secBench?.shrunk_p25 ?? gP25;
    const sP50 = secBench?.shrunk_median ?? gP50;
    const sP75 = secBench?.shrunk_p75 ?? gP75;
    const arr = byCategory.get(cat) ?? [];
    const n = arr.length;
    const wCat = round4(n / (n + cfg.category_prior_k));

    const r25 = n > 0 ? quantile(arr, 0.25)! : null;
    const r50 = n > 0 ? quantile(arr, 0.5)! : null;
    const r75 = n > 0 ? quantile(arr, 0.75)! : null;

    // Blend empirical category quartiles with sector quartiles; sparse categories (n < 3) borrow sector IQR.
    const baseMult = round4(r50 === null ? sP50 : wCat * r50 + (1 - wCat) * sP50);
    const empLow = n >= 3 && r25 !== null ? wCat * r25 + (1 - wCat) * sP25 : sP25;
    const empHigh = n >= 3 && r75 !== null ? wCat * r75 + (1 - wCat) * sP75 : sP75;
    // Shrink extreme sector spread toward a realistic credible envelope that still widens cleanly as (1 - wCat) grows.
    const unc = 0.22 * (1 - wCat);
    const floorBand = baseMult * (0.58 - unc * 0.65);
    const ceilBand = baseMult * (1.48 + unc * 1.35);
    const shrunkLow = 0.55 * empLow + 0.45 * floorBand;
    const shrunkHigh = 0.55 * empHigh + 0.45 * ceilBand;

    const peerLow = round4(clamp(Math.min(shrunkLow, baseMult * (0.82 - unc * 0.3)), Math.max(cfg.ratio_floor * 0.75, baseMult * 0.42), baseMult));
    const peerHigh = round4(clamp(Math.max(shrunkHigh, baseMult * (1.2 + unc * 0.5)), baseMult, Math.min(cfg.ratio_cap * 1.15, baseMult * 1.95)));

    categories[cat] = {
      category: cat,
      sector: sec,
      live_count: n,
      shrinkage_weight: wCat,
      raw_p25: r25 === null ? null : round4(r25),
      raw_median: r50 === null ? null : round4(r50),
      raw_p75: r75 === null ? null : round4(r75),
      sector_prior: round4(sP50),
      peer_low: peerLow,
      peer_multiple: baseMult,
      peer_high: peerHigh,
    };
  }

  const knownAges: number[] = [];
  for (const p of pretokenSet) {
    const d = ageDays(asOf, p.listed_at);
    if (d !== null) knownAges.push(d);
  }
  const medianPreAge = Math.round(quantile(knownAges, 0.5) ?? cfg.unknown_age_days);

  return {
    global_p25: gP25,
    global_median: gP50,
    global_p75: gP75,
    live_comp_count: liveComps.length,
    median_pretoken_age_days: medianPreAge,
    sectors,
    categories,
  };
}

/** Scores valuation confidence (0-100) from peer sample shrinkage weight, peer IQR tightness, and field completeness. */
export function assessConfidence(
  p: SnapshotProtocol,
  ageObserved: boolean,
  wCat: number,
  peerLow: number,
  peerBase: number,
  peerHigh: number,
  compCount: number,
): { score: number; tier: 'High' | 'Med' | 'Low'; note: string } {
  const evidencePts = Math.round(50 * wCat);
  const spreadRatio = (peerHigh - peerLow) / Math.max(0.05, peerBase);
  const tightnessPts = Math.round(clamp(20 * (1 - clamp((spreadRatio - 0.5) / 1.5, 0, 1)), 4, 20));
  const has7d = p.change_7d !== null && Number.isFinite(p.change_7d);
  const hasMeta = p.chains.length > 0 && p.category !== null;
  const completenessPts = (ageObserved ? 14 : 0) + (has7d ? 10 : 0) + (hasMeta ? 6 : 3);
  const score = clamp(evidencePts + tightnessPts + completenessPts, 10, 99);
  const tier: 'High' | 'Med' | 'Low' = score >= 70 ? 'High' : score >= 50 ? 'Med' : 'Low';
  const missing: string[] = [];
  if (!ageObserved) missing.push('age imputed');
  if (!has7d) missing.push('7d imputed');
  const fieldText = missing.length === 0 ? '3/3 fields' : missing.join(', ');
  const note = `w=${Math.round(wCat * 100)}% (${compCount} comp${compCount === 1 ? '' : 's'}) · ${fieldText}`;
  return { score, tier, note };
}

/** Evaluates one pre-token protocol's Low/Base/High implied FDV and confidence from snapshot fields and peer benchmarks. */
export function computeImpliedValue(
  p: SnapshotProtocol,
  asOf: string,
  benchmarks: BenchmarkTable,
  cfg: ModelConfig = DEFAULT_CONFIG,
): { implied: number; model: ValuationBreakdown } {
  const cat = p.category ?? 'Other';
  const bench = benchmarks.categories[cat];
  const sector = bench?.sector ?? sectorOf(p.category);
  const peerLow = bench?.peer_low ?? round4(benchmarks.global_p25);
  const peerMultiple = bench?.peer_multiple ?? benchmarks.global_median;
  const peerHigh = bench?.peer_high ?? round4(benchmarks.global_p75);
  const peerCompCount = bench?.live_count ?? 0;
  const shrinkageWeight = bench?.shrinkage_weight ?? 0;
  const sectorPrior = bench?.sector_prior ?? benchmarks.global_median;

  const observedAge = ageDays(asOf, p.listed_at);
  const ageSource: 'listed_at' | 'imputed-median' = observedAge !== null ? 'listed_at' : 'imputed-median';
  const effectiveAge = observedAge !== null ? observedAge : benchmarks.median_pretoken_age_days;

  const hasGrowth = p.change_7d !== null && Number.isFinite(p.change_7d);
  const growthSource: 'observed' | 'imputed-zero' = hasGrowth ? 'observed' : 'imputed-zero';
  const growthPct = round4(clamp(hasGrowth ? p.change_7d! : 0, cfg.growth_floor, cfg.growth_cap));
  const growthMult = round4(1 + (growthPct / 100) * cfg.growth_weight);
  const maturityMult = round4(
    cfg.maturity_floor + (Math.min(Math.max(effectiveAge, 0), cfg.maturity_days) / cfg.maturity_days) * cfg.maturity_range,
  );
  const chainCount = Math.max(1, p.chains.length);
  const chainMult = round4(1 + cfg.chain_weight * Math.min(Math.log2(chainCount), cfg.chain_log_cap));

  const factor = growthMult * maturityMult * chainMult;
  const implied = Math.max(1, Math.round(p.tvl_usd * peerMultiple * factor));
  const ageLo = ageSource === 'imputed-median' ? 0.92 : 1;
  const ageHi = ageSource === 'imputed-median' ? 1.08 : 1;
  const lowUsd = Math.max(1, Math.min(implied, Math.round(p.tvl_usd * peerLow * factor * ageLo)));
  const highUsd = Math.max(implied, Math.round(p.tvl_usd * peerHigh * factor * ageHi));

  const conf = assessConfidence(p, observedAge !== null, shrinkageWeight, peerLow, peerMultiple, peerHigh, peerCompCount);
  const estPool = Math.max(1, Math.round(implied * (cfg.airdrop_alloc_pct / 100)));
  const estYieldPer1k = Math.max(1, Math.round((estPool / Math.max(1, p.tvl_usd)) * 1000));

  return {
    implied,
    model: {
      sector,
      peer_low: peerLow,
      peer_multiple: peerMultiple,
      peer_high: peerHigh,
      peer_comp_count: peerCompCount,
      shrinkage_weight: shrinkageWeight,
      sector_prior: sectorPrior,
      growth_pct: growthPct,
      growth_source: growthSource,
      growth_multiplier: growthMult,
      maturity_multiplier: maturityMult,
      chain_multiplier: chainMult,
      age_days: observedAge,
      effective_age_days: effectiveAge,
      age_source: ageSource,
      low_usd: lowUsd,
      high_usd: highUsd,
      confidence_score: conf.score,
      confidence_tier: conf.tier,
      confidence_note: conf.note,
      est_airdrop_pool_usd: estPool,
      est_yield_per_1k_usd: estYieldPer1k,
    },
  };
}

/** Runs Leave-One-Out (LOO) held-out validation & term-retention ablation on live-token DeFi comps. */
export function backtestHoldout(
  liveComps: SnapshotProtocol[],
  pretokenSet: SnapshotProtocol[],
  asOf: string,
  cfg: ModelConfig = DEFAULT_CONFIG,
): HoldoutSummary {
  const specs: Array<{ id: string; label: string; ablated: boolean; c: ModelConfig }> = [
    { id: 'full', label: 'Full model (peer × growth × maturity × chain)', ablated: false, c: cfg },
    { id: 'no_growth', label: 'Drop 7d growth term', ablated: true, c: { ...cfg, growth_weight: 0 } },
    { id: 'no_maturity', label: 'Drop age maturity term', ablated: true, c: { ...cfg, maturity_floor: 1, maturity_range: 0 } },
    { id: 'no_chain', label: 'Drop multi-chain term', ablated: true, c: { ...cfg, chain_weight: 0 } },
    {
      id: 'peer_only',
      label: 'Peer multiple only (drop all 3)',
      ablated: false,
      c: { ...cfg, growth_weight: 0, maturity_floor: 1, maturity_range: 0, chain_weight: 0 },
    },
  ];
  const absLogs: number[][] = specs.map(() => []);
  const signedLogs: number[][] = specs.map(() => []);
  for (let i = 0; i < liveComps.length; i++) {
    const target = liveComps[i]!;
    const train = liveComps.filter((_, j) => j !== i);
    const bench = derivePeerBenchmarks(train, pretokenSet, asOf, cfg);
    const actual = target.mcap_usd!;
    for (let s = 0; s < specs.length; s++) {
      const pred = computeImpliedValue(target, asOf, bench, specs[s]!.c).implied;
      const lr = Math.log(pred / actual);
      absLogs[s]!.push(Math.abs(lr));
      signedLogs[s]!.push(lr);
    }
  }
  const fullErr = round4(Math.exp(quantile(absLogs[0]!, 0.5) ?? 0));
  const fullBias = round4(Math.exp(quantile(signedLogs[0]!, 0.5) ?? 0));
  const variants: HoldoutVariant[] = specs.map((sp, s) => {
    const geoErr = round4(Math.exp(quantile(absLogs[s]!, 0.5) ?? 0));
    const bias = round4(Math.exp(quantile(signedLogs[s]!, 0.5) ?? 0));
    return {
      id: sp.id,
      label: sp.label,
      geo_med_err: geoErr,
      med_bias: bias,
      delta_vs_full: round4(geoErr - fullErr),
      improves: sp.ablated ? geoErr > fullErr : null,
    };
  });
  const termsImproved = variants.filter((v) => v.improves === true).length;
  return {
    n: liveComps.length,
    full_geo_med_err: fullErr,
    full_med_bias: fullBias,
    terms_improved: termsImproved,
    terms_total: 3,
    variants,
  };
}

interface ChainGasProfile {
  label: string;
  setupGas: number;
  weeklyGas: number;
  walletNote: string;
}

export function gasProfileFor(chain: string): ChainGasProfile {
  const c = chain.toLowerCase();
  if (c === 'ethereum') {
    return {
      label: 'Ethereum L1',
      setupGas: 12,
      weeklyGas: 4,
      walletNote: 'fund a dedicated EVM wallet during off-peak UTC hours (gas ~5-15 gwei)',
    };
  }
  if (/solana|sui|stellar|algorand|tron|aptos|ton|ripple|noble|bittensor/.test(c)) {
    return {
      label: `${chain} fast L1`,
      setupGas: 1,
      weeklyGas: 0.25,
      walletNote: `fund a dedicated ${chain} wallet with native gas (<$1 covers dozens of transactions)`,
    };
  }
  if (/base|arbitrum|optimism|polygon|ink|monad|unichain|scroll|linea|avalanche|binance|flare|plume|plasma|berachain|katana|corn|arc|pharos|hyperliquid|morph|bsquared/.test(c)) {
    return {
      label: `${chain} low-fee EVM`,
      setupGas: 2,
      weeklyGas: 0.5,
      walletNote: `bridge USDC/ETH to ${chain} via an official bridge into a dedicated farming wallet`,
    };
  }
  return {
    label: chain,
    setupGas: 4,
    weeklyGas: 1,
    walletNote: `prepare a dedicated ${chain} wallet with native gas reserve for approvals and unwinds`,
  };
}

function capitalForTvlAndGas(tvlUsd: number, setupGas: number): number {
  const base = tvlUsd >= 1_000_000_000 ? 250 : tvlUsd >= 250_000_000 ? 175 : tvlUsd >= 50_000_000 ? 125 : 75;
  return setupGas >= 10 ? Math.max(base, 350) : base;
}

function holdDaysFor(age: number | null, change7d: number | null): number {
  let days = age === null ? 45 : age < 120 ? 60 : age < 365 ? 45 : 30;
  if (change7d !== null && change7d >= 15) days = Math.min(60, days + 15);
  return days;
}

function fmtUsdCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

function fmtDollar(n: number): string {
  return n >= 10 ? `$${Math.round(n)}` : `$${n.toFixed(1)}`;
}

/** Derives transparent, snapshot-backed risk flags for a protocol. */
export function assessRisks(p: SnapshotProtocol, model: ValuationBreakdown): string[] {
  const flags: string[] = [];
  if (p.change_7d !== null && p.change_7d <= -10) {
    flags.push(`7d TVL outflow (${p.change_7d.toFixed(1)}%): verify exit liquidity before sizing up`);
  }
  if (p.change_7d !== null && p.change_7d >= 80) {
    flags.push(`Rapid 7d TVL spike (+${p.change_7d.toFixed(0)}%): verify organic stickiness vs mercenary capital`);
  }
  if (model.age_days !== null && model.age_days < 90) {
    flags.push(`Early contract age (${model.age_days}d tracked): cap allocation to smart-contract risk budget`);
  }
  if (model.age_source === 'imputed-median') {
    flags.push(`listed_at missing in snapshot: age imputed to ${model.effective_age_days}d median (-12 conf, band widened ±8%)`);
  }
  if (model.peer_comp_count <= 2) {
    flags.push(`Sparse category comps (n=${model.peer_comp_count}, w=${Math.round(model.shrinkage_weight * 100)}%): multiple shrunk heavily toward ${model.sector} prior`);
  }
  if (p.chains.length <= 1) {
    flags.push(`Single-chain concentration (${p.chains[0] ?? 'unlisted'}): ecosystem-specific gas & bridge risk`);
  }
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('rwa') || c.includes('cedefi')) {
    flags.push('RWA/CeDeFi compliance gate: minting or redemption may require KYC/whitelist checks');
  }
  if (flags.length === 0) {
    flags.push('Multi-chain, seasoned TVL profile: standard smart-contract and token-timing uncertainty applies');
  }
  return flags;
}

/** Builds an auditable 5-step farm playbook with per-step data source, cost, time, expected output, and Total Ledger. */
export function buildFarmPlan(
  p: SnapshotProtocol,
  model: ValuationBreakdown,
  impliedUsd: number,
  allocPct: number = DEFAULT_CONFIG.airdrop_alloc_pct,
): FarmPlanSummary {
  const primary = p.chains.length > 0 ? p.chains[0]! : 'primary chain';
  const secondary = p.chains.length > 1 ? p.chains[1]! : null;
  const gas = gasProfileFor(primary);
  const secGas = secondary ? gasProfileFor(secondary) : gas;
  const capital = capitalForTvlAndGas(p.tvl_usd, gas.setupGas);
  const splitCap = Math.round(capital * 0.35);
  const totalCap = capital + splitCap;
  const hold = holdDaysFor(model.age_days, p.change_7d);
  const weeks = Math.max(4, Math.round(hold / 7));
  const secSetupGas = Math.max(1, Math.round(secGas.setupGas * (secondary ? 0.85 : 0.6)));
  const cadenceGas = Math.max(1, Math.round(gas.weeklyGas * weeks));
  const estGasUsd = Math.max(1, Math.round(gas.setupGas + secSetupGas + cadenceGas));

  const c = (p.category ?? '').toLowerCase();
  const estFeesUsd = /derivative|perpetual|prediction|otc/.test(c)
    ? Math.max(2, Math.round(capital * 0.02))
    : /dex|liquidity|farm|leveraged/.test(c)
      ? Math.max(1, Math.round(capital * 0.005))
      : /lend|cdp|collateral/.test(c)
        ? Math.max(1, Math.round(capital * 0.004))
        : 0;
  const estTotalCostUsd = estGasUsd + estFeesUsd;

  const shareFrac = totalCap / Math.max(1, p.tvl_usd);
  const retLow = round2(shareFrac * model.low_usd * (allocPct / 100));
  const retBase = round2(shareFrac * impliedUsd * (allocPct / 100));
  const retHigh = round2(shareFrac * model.high_usd * (allocPct / 100));
  const netBase = round2(retBase - estTotalCostUsd);
  const coverage = round2(retBase / Math.max(1, estTotalCostUsd));
  const yieldPerDollar = retBase / Math.max(1, totalCap);
  const breakevenCap = Math.max(totalCap, Math.ceil((estTotalCostUsd * 1.25) / Math.max(0.0005, yieldPerDollar) / 25) * 25);
  const paybackSummary =
    coverage >= 1
      ? `At TGE (${hold}d hold · ${coverage.toFixed(1)}x cost cov.)`
      : `At TGE (${hold}d · scale >=$${breakevenCap} for 1.25x cov.)`;

  const coreRetBase = round2(retBase * (capital / totalCap));
  const splitRetBase = round2(retBase * (splitCap / totalCap));
  const tvlLabel = fmtUsdCompact(p.tvl_usd);
  const catLabel = p.category ?? 'Other';
  const ageSrc =
    model.age_source === 'listed_at'
      ? `listed_at=${p.listed_at} (${model.age_days}d)`
      : `listed_at=null (imputed ${model.effective_age_days}d)`;
  const flowSrc = p.change_7d !== null ? `change_7d=${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%` : 'change_7d=null';
  const n = p.name;

  let strategyTag = 'Core deposit';
  let coreStep: FarmStep;
  let depthStep: FarmStep;
  let cadenceStep: FarmStep;

  if (c.includes('curator')) {
    strategyTag = 'Curated vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC into ${n}'s deepest curated vault on ${primary}, checking curator fee and cap headroom.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Core TVL share (~${fmtDollar(coreRetBase)} base est. + vault APY)`,
    };
    depthStep = {
      phase: 'Diversify',
      action: secondary
        ? `Allocate $${splitCap} into a second ${n} curated vault on ${secondary} to span multiple curated markets and chains.`
        : `Split $${splitCap} into a secondary ${n} collateral vault on ${primary} to qualify for multi-vault depositor tiers.`,
      source: secondary ? `chains=${p.chains.length} (chains[1]=${secondary})` : `chains=1 (${primary}), category=${catLabel}`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
      output: `Multi-vault tier weight (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Review vault APY and rebalance once every 14 days over ${weeks} weeks to record recurring active epochs.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${Math.max(1, Math.round(cadenceGas * 0.7))} gas total`,
      time: `10 min biweekly (${hold}d hold)`,
      output: `${Math.max(2, Math.round(weeks / 2))} active biweekly epochs logged`,
    };
  } else if (c.includes('allocator')) {
    strategyTag = 'Allocator vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC/ETH into ${n}'s flagship allocator vault on ${primary} and retain the receipt token.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Receipt token accruing (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Compose',
      action: secondary
        ? `Deploy $${splitCap} on ${secondary} via ${n} and pair the receipt token in an eligible lending or LP market.`
        : `Use ${n}'s receipt token in one ${primary} integration (or add $${splitCap} to a second vault tier) for stacked points.`,
      source: secondary ? `chains=${p.chains.length} (chains[1]=${secondary})` : `chains=1 (${primary}), category=${catLabel}`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '15 min setup',
      output: `Composable multiplier weight (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Verify epoch accruals weekly across ${hold} days and check withdrawal cooldowns before scheduling unwinds.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas over ${weeks}w`,
      time: `10 min/week (${hold}d hold)`,
      output: `${weeks} weekly snapshot epochs verified`,
    };
  } else if (/lend|cdp|collateral/.test(c)) {
    strategyTag = 'Supply + borrow loop';
    coreStep = {
      phase: 'Deploy',
      action: `Supply $${capital} blue-chip collateral (USDC/ETH) to ${n}'s main market on ${primary} to start supplier accrual.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} collateral + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Supplier weight active (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Borrow',
      action: `Borrow ~35% LTV ($${splitCap}) in stablecoins against your ${n} supply on ${primary} while keeping health factor > 2.0.`,
      source: `category=${catLabel}, chains[0]=${primary}`,
      cost: `~$${secSetupGas} gas + ~$${estFeesUsd} net borrow spread`,
      time: '10 min setup',
      output: `Dual supply+borrow tier (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Monitor health factor weekly and repay/re-borrow a small tranche every 10-14 days over ${hold} days.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas total`,
      time: `10 min/week (${hold}d hold)`,
      output: `${weeks} healthy borrower epochs + 0 liquidation risk`,
    };
  } else if (/dex|liquidity|farm|leveraged/.test(c)) {
    strategyTag = 'LP + organic swaps';
    coreStep = {
      phase: 'Deploy',
      action: `Provide $${capital} balanced LP in ${n}'s deepest stable/major pair on ${primary} in a wide range to curb IL.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} LP capital + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `LP fee accrual + core share (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Volume',
      action: `Execute 3-4 organic swaps ($${Math.round(capital * 0.4)} each) across distinct pools on ${n} (${primary}${secondary ? `/${secondary}` : ''}).`,
      source: secondary ? `category=${catLabel}, chains[0..1]=${primary}/${secondary}` : `category=${catLabel}, chains[0]=${primary}`,
      cost: `~$${estFeesUsd} swap fees + ~$${secSetupGas} gas`,
      time: '15 min week 1',
      output: `~$${Math.round(capital * 1.4)} taker volume (+${fmtDollar(splitRetBase)} tier est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Harvest LP fees, re-center if out of range, and log 1 qualifying swap per week across ${hold} days.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas (offset by LP fees)`,
      time: `15 min/week (${hold}d hold)`,
      output: `${weeks} continuous LP + active trader weeks`,
    };
  } else if (/rwa|stable|cedefi/.test(c)) {
    strategyTag = 'Yield asset hold';
    coreStep = {
      phase: 'Deploy',
      action: `Verify onboarding eligibility on ${n}, then mint or acquire $${capital} of its yield-bearing RWA/stable asset on ${primary}.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas/mint`,
      time: '20 min setup',
      output: `Yield asset balance active (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Utilize',
      action: secondary
        ? `Hold ${n} on ${primary} and deploy $${splitCap} in secondary liquidity or staking on ${secondary} for cross-chain snapshots.`
        : `Stake $${splitCap} of ${n}'s yield asset in its native savings or ecosystem pool on ${primary} instead of idle holding.`,
      source: secondary ? `chains=${p.chains.length} (chains[1]=${secondary})` : `chains=1 (${primary}), category=${catLabel}`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
      output: `Active holder multiplier (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Hold continuously across ${hold} days of yield epochs and verify secondary DEX or direct redemption liquidity weekly.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * 2))} gas (low churn)`,
      time: `5 min/week (${hold}d hold)`,
      output: `${hold}d uninterrupted holder history + yield accrual`,
    };
  } else if (/basis|yield|index/.test(c)) {
    strategyTag = 'Basis / yield vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC into ${n}'s delta-neutral basis or yield vault on ${primary}, noting funding rate and maturity.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Basis/yield position active (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Optimize',
      action: `Split $${splitCap} into a locked or PT/YT tranche on ${n} (${primary}${secondary ? `/${secondary}` : ''}) where time multipliers apply.`,
      source: secondary ? `category=${catLabel}, chains=${p.chains.length}` : `category=${catLabel}, chains[0]=${primary}`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
      output: `Boosted maturity weight (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Track funding/yield spread weekly and roll matured tranches across at least ${hold} days of reward epochs.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas total`,
      time: `10 min/week (${hold}d hold)`,
      output: `${weeks} consecutive yield-epoch snapshots`,
    };
  } else if (/derivative|perpetual|prediction|otc/.test(c)) {
    strategyTag = 'Margin + hedged vol';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC margin into ${n} on ${primary} and verify maker/taker fee schedule and liquidation buffers.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} margin + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Active margin account (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Trade',
      action: `Run low-leverage (1-2x) delta-hedged orders totaling 4-6x margin volume on ${n} across distinct liquid markets.`,
      source: `category=${catLabel}, tvl_usd=${tvlLabel}`,
      cost: `~$${estFeesUsd} trading fees + ~$${secSetupGas} gas`,
      time: '20 min week 1',
      output: `~$${Math.round(capital * 5)} volume tier (+${fmtDollar(splitRetBase)} est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Maintain active margin/OI with 1-2 controlled trades per week across ${hold} days for trader-epoch history.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas + spread`,
      time: `15 min/week (${hold}d hold)`,
      output: `${weeks} active trader epochs + OI weight`,
    };
  } else {
    strategyTag = 'Ecosystem stake/use';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit or stake $${capital} USDC/native capital into ${n}'s primary contract on ${primary} and keep receipt active.`,
      source: `tvl_usd=${tvlLabel}, category=${catLabel}, chains[0]=${primary}`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
      output: `Primary contract weight (~${fmtDollar(coreRetBase)} base est.)`,
    };
    depthStep = {
      phase: 'Engage',
      action: secondary
        ? `Execute a secondary $${splitCap} interaction on ${n} via ${secondary} so wallet history spans multiple chains.`
        : `Complete a secondary interaction (delegate, compound, or route) on ${n} (${primary}) to avoid single-tx flags.`,
      source: secondary ? `chains=${p.chains.length} (chains[1]=${secondary})` : `chains=1 (${primary}), category=${catLabel}`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
      output: `Multi-action footprint (+${fmtDollar(splitRetBase)} base est.)`,
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Log one maintenance tx every 7-14 days and hold through ${hold} days of continuous protocol snapshots.`,
      source: `${ageSrc}, ${flowSrc} -> ${hold}d hold`,
      cost: `~$${cadenceGas} gas over ${weeks}w`,
      time: `10 min/week (${hold}d hold)`,
      output: `${weeks} active snapshot weeks verified`,
    };
  }

  const prepStep: FarmStep = {
    phase: 'Prep',
    action: `On ${primary}, ${gas.walletNote}; isolate token approvals for ${n} and keep seed backup offline.`,
    source: `chains[0]=${primary} (${gas.label})`,
    cost: `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} gas buffer`,
    time: '5 min prep',
    output: `Isolated wallet funded; zero cross-protocol approval blast radius`,
  };

  const verifyStep: FarmStep = {
    phase: 'Verify',
    action:
      p.change_7d !== null && p.change_7d <= -10
        ? `Because 7d TVL moved ${p.change_7d.toFixed(1)}%, verify exit liquidity before unwind; reconcile ${n} points & archive tx hashes.`
        : `After day ${hold}, verify ${n}'s official points/rewards tracker before unwinding and archive all tx hashes.`,
    source: `implied=${fmtUsdCompact(model.low_usd)}-${fmtUsdCompact(model.high_usd)}, tvl=${tvlLabel}, ${allocPct}% alloc`,
    cost: '$0 check (unwind gas only)',
    time: '10 min exit',
    output: `Ledger reconciled: ${fmtDollar(retLow)}-${fmtDollar(retHigh)} est. vs ~$${estTotalCostUsd} cost`,
  };

  const ledger: FarmLedger = {
    capital_usd: capital,
    split_capital_usd: splitCap,
    total_capital_usd: totalCap,
    est_gas_usd: estGasUsd,
    est_fees_usd: estFeesUsd,
    est_total_cost_usd: estTotalCostUsd,
    return_low_usd: retLow,
    return_base_usd: retBase,
    return_high_usd: retHigh,
    net_base_usd: netBase,
    cost_coverage: coverage,
    breakeven_capital_usd: breakevenCap,
    payback_summary: paybackSummary,
  };

  return {
    capital_usd: capital,
    split_capital_usd: splitCap,
    est_gas_usd: estGasUsd,
    est_fees_usd: estFeesUsd,
    hold_days: hold,
    primary_chain: primary,
    secondary_chain: secondary,
    strategy_tag: strategyTag,
    ledger,
    steps: [prepStep, coreStep, depthStep, cadenceStep, verifyStep],
  };
}

/** Formats one FarmStep as an auditable, gate-compliant string (20..600 chars) with Source, Cost, Time, and Output. */
export function formatFarmStep(step: FarmStep): string {
  let s = `[${step.phase}] ${step.action} Source: ${step.source}. Cost: ${step.cost}. Time: ${step.time}. Output: ${step.output}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep position active through snapshot.`;
  return s;
}

/** Builds the ranked pre-token board, live-comp pool, and audited noise-quarantine dataset from snapshot.json. */
export function buildRadar(
  snapshot: Snapshot,
  cfg: ModelConfig = DEFAULT_CONFIG,
): { board: BoardRow[]; radar: RadarData } {
  const bySlug = new Map<string, SnapshotProtocol>(snapshot.protocols.map((p) => [p.slug, p]));
  const wlSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, { p: SnapshotProtocol; tier: 'watchlist' | 'early' }>();
  const quarantined: QuarantinedRow[] = [];

  // 1. Floor: 100% of snapshot.watchlist
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, { p, tier: 'watchlist' });
  }

  // 2. Partition remaining pre-token protocols into clean early discovery vs audited noise quarantine
  const preNonWl = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  for (const p of preNonWl) {
    const noise = classifyNoise(p, snapshot.floor_usd);
    if (noise === null) {
      chosen.set(p.slug, { p, tier: 'early' });
    } else {
      quarantined.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        listed_at: p.listed_at,
        bucket: noise.bucket,
        rule: noise.rule,
      });
    }
  }

  // 3. Safety net for hypothetical tiny snapshots so board always satisfies >= 100 rows when possible
  if (chosen.size < MIN_BOARD_ROWS) {
    for (const q of quarantined) {
      if (chosen.size >= MIN_BOARD_ROWS) break;
      if (q.bucket === 'CEX & Custodial') continue;
      const p = bySlug.get(q.slug);
      if (p) chosen.set(p.slug, { p, tier: 'early' });
    }
  }

  const chosenProtos = [...chosen.values()].map((x) => x.p);
  const liveCompProtos = snapshot.protocols
    .filter(isLiveCompEligible)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const benchmarks = derivePeerBenchmarks(liveCompProtos, chosenProtos, snapshot.as_of, cfg);

  const scored = [...chosen.values()].map(({ p, tier }) => {
    const { implied, model } = computeImpliedValue(p, snapshot.as_of, benchmarks, cfg);
    const plan = buildFarmPlan(p, model, implied, cfg.airdrop_alloc_pct);
    const risks = assessRisks(p, model);
    return { p, tier, implied, model, plan, risks };
  });

  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scored.map((s, idx) => ({
    rank: idx + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    tier: s.tier,
    token_status: 'no-token-recorded',
    age_days: s.model.age_days,
    age_source: s.model.age_source,
    implied_value_usd: s.implied,
    model: s.model,
    ledger: s.plan.ledger,
    risk_flags: s.risks,
    farm_steps: s.plan.steps.map(formatFarmStep),
  }));

  const rows: RadarRow[] = scored.map((s, idx) => ({
    rank: idx + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    sector: s.model.sector,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.model.age_days,
    effective_age_days: s.model.effective_age_days,
    age_source: s.model.age_source,
    tier: s.tier,
    implied_value_usd: s.implied,
    low_usd: s.model.low_usd,
    high_usd: s.model.high_usd,
    peer_low: s.model.peer_low,
    peer_multiple: s.model.peer_multiple,
    peer_high: s.model.peer_high,
    peer_comp_count: s.model.peer_comp_count,
    shrinkage_weight: s.model.shrinkage_weight,
    growth_multiplier: s.model.growth_multiplier,
    maturity_multiplier: s.model.maturity_multiplier,
    chain_multiplier: s.model.chain_multiplier,
    confidence_score: s.model.confidence_score,
    confidence_tier: s.model.confidence_tier,
    confidence_note: s.model.confidence_note,
    est_airdrop_pool_usd: s.model.est_airdrop_pool_usd,
    est_yield_per_1k_usd: s.model.est_yield_per_1k_usd,
    capital_usd: s.plan.capital_usd,
    split_capital_usd: s.plan.split_capital_usd,
    est_gas_usd: s.plan.est_gas_usd,
    est_fees_usd: s.plan.est_fees_usd,
    hold_days: s.plan.hold_days,
    strategy_tag: s.plan.strategy_tag,
    risk_flags: s.risks,
  }));

  const live_comps: LiveRow[] = liveCompProtos.map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    sector: sectorOf(p.category),
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd!,
    mcap_tvl: round4(p.mcap_usd! / p.tvl_usd),
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    symbol: p.symbol,
  }));

  const liveCompSlugs = new Set(liveCompProtos.map((p) => p.slug));
  const other_traded: OtherTradedRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && !liveCompSlugs.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => {
      const cat = p.category ?? '';
      const reason = NOISE_PATTERNS.CEX_CATEGORIES.has(cat)
        ? 'excluded:CEX'
        : NOISE_PATTERNS.BRIDGE_CATEGORIES.has(cat) || NOISE_PATTERNS.WRAPPED_STAKED_CATEGORIES.has(cat)
          ? `excluded:${cat}`
          : p.mcap_usd === null || p.mcap_usd <= 0
            ? 'token-recorded (no mcap)'
            : 'excluded:other';
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        gecko_id: p.gecko_id,
        reason,
      };
    });

  const holdout = backtestHoldout(liveCompProtos, chosenProtos, snapshot.as_of, cfg);

  const quarantineBuckets: Record<string, number> = {};
  for (const q of quarantined) {
    quarantineBuckets[q.bucket] = (quarantineBuckets[q.bucket] ?? 0) + 1;
  }

  const allLiveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const earlySize = board.filter((r) => !wlSet.has(r.slug)).length;
  const totalBoardTvl = board.reduce((sum, r) => sum + r.tvl_usd, 0);
  const totalImpliedFdv = board.reduce((sum, r) => sum + r.implied_value_usd, 0);

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    config: cfg,
    benchmarks,
    holdout,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: earlySize,
    live_total: allLiveCount,
    quarantined_count: quarantined.length,
    quarantine_buckets: quarantineBuckets,
    total_board_tvl_usd: totalBoardTvl,
    total_implied_fdv_usd: totalImpliedFdv,
    rows,
    live_comps,
    quarantined,
    other_traded,
  };

  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no valid as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no valid floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json protocol ${i} lacks slug, name or tvl_usd`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Local pre-flight gate validator mirroring the competition's board checks. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows (must be 100..4000)`;
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!validSlugs.has(r.slug)) return `invented slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!r.name.trim()) return `empty name for ${r.slug}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `invalid implied_value_usd for ${r.slug}: ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps (must be 3..12)`;
    }
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} chars (must be 20..600)`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `misses ${missing.length} watchlist slug(s): ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} (${board[i]!.slug}) outranks row ${i} (${board[i - 1]!.slug}) on implied value`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
