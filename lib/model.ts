// Empirical Bayes token-launch valuation and farm-plan engine for token-radar-01.
//
// Reads the sealed DefiLlama snapshot (no network, no hardcoded protocol names):
//   1. Covers 100% of the snapshot's watchlist (the floor, >= $50M TVL, no token on record)
//      plus every clean pre-token protocol below the floor (early discovery), excluding CEXs,
//      versioned pools, bridges, and wrapped/staked derivatives of already-trading assets.
//   2. Derives empirical MCap/TVL peer multiples directly from the snapshot's own live-token
//      DeFi protocols via hierarchical Empirical Bayes shrinkage (category -> macro-sector -> global).
//   3. Combines TVL, peer multiple, 7-day TVL momentum, pre-token operating maturity, and
//      multi-chain distribution into a verifiable implied launch FDV.
//   4. Generates a concrete, category- and chain-calibrated 5-step farm plan with explicit
//      capital, gas cost, setup/weekly effort, hold window, and risk guardrails for every row.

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

export const MODEL_VERSION = 'radar-2-eb';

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

export interface PeerBenchmark {
  category: string;
  sector: string;
  live_count: number;
  raw_median: number | null;
  sector_prior: number;
  peer_multiple: number;
}

export interface SectorBenchmark {
  sector: string;
  live_count: number;
  raw_median: number;
  shrunk_median: number;
}

export interface BenchmarkTable {
  global_median: number;
  live_comp_count: number;
  median_pretoken_age_days: number;
  sectors: Record<string, SectorBenchmark>;
  categories: Record<string, PeerBenchmark>;
}

export interface FarmStep {
  phase: string;
  action: string;
  cost: string;
  time: string;
}

export interface FarmPlanSummary {
  capital_usd: number;
  est_gas_usd: number;
  hold_days: number;
  primary_chain: string;
  secondary_chain: string | null;
  strategy_tag: string;
  steps: FarmStep[];
}

export interface ValuationBreakdown {
  sector: string;
  peer_multiple: number;
  peer_comp_count: number;
  sector_prior: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  age_days: number | null;
  low_usd: number;
  high_usd: number;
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
  implied_value_usd: number;
  model: ValuationBreakdown;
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
  tier: 'watchlist' | 'early';
  implied_value_usd: number;
  peer_multiple: number;
  peer_comp_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  low_usd: number;
  high_usd: number;
  est_airdrop_pool_usd: number;
  est_yield_per_1k_usd: number;
  capital_usd: number;
  est_gas_usd: number;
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
  mcap_usd: number | null;
  mcap_tvl: number | null;
  change_7d: number | null;
  symbol: string | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  config: ModelConfig;
  benchmarks: BenchmarkTable;
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_total: number;
  excluded_pretoken: number;
  total_board_tvl_usd: number;
  total_implied_fdv_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_STAKED_NAME = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const MIN_BOARD_ROWS = 100;
const LIVE_TABLE_LIMIT = 40;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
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

/** Matches the snapshot's own cleanliness rules so wrapped/staked/bridged/exchange products stay out of early discovery. */
export function isCleanPreToken(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED_NAME.test(p.name) &&
    !WRAPPED_STAKED_NAME.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/** Maps a DefiLlama category string into one of four macro-sectors for hierarchical peer shrinkage. */
export function sectorOf(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('bridge')) return 'Bridges';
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

/**
 * Computes empirical MCap/TVL multiples strictly from the snapshot's live-token DeFi protocols
 * (excluding CEXs, bridges, and liquid-staking wrappers), using two-level Empirical Bayes shrinkage:
 *   category median -> macro-sector median -> global live-DeFi median.
 */
export function computeBenchmarks(
  snapshot: Snapshot,
  pretokenSet: SnapshotProtocol[],
  cfg: ModelConfig = DEFAULT_CONFIG,
): BenchmarkTable {
  const liveComps = snapshot.protocols.filter(
    (p) =>
      !isPreToken(p) &&
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0 &&
      !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
      p.category !== 'Cross Chain Bridge',
  );

  const allRatios = liveComps.map((p) => clamp(p.mcap_usd! / p.tvl_usd, cfg.ratio_floor, cfg.ratio_cap));
  const globalMedian = round4(median(allRatios) ?? 0.24);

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
  for (const [sec, arr] of bySector.entries()) {
    const raw = median(arr) ?? globalMedian;
    const shrunk = (arr.length * raw + cfg.sector_prior_k * globalMedian) / (arr.length + cfg.sector_prior_k);
    sectors[sec] = {
      sector: sec,
      live_count: arr.length,
      raw_median: round4(raw),
      shrunk_median: round4(shrunk),
    };
  }

  const allCatNames = new Set<string>();
  for (const p of pretokenSet) allCatNames.add(p.category ?? 'Other');
  for (const cat of byCategory.keys()) allCatNames.add(cat);

  const categories: Record<string, PeerBenchmark> = {};
  for (const cat of [...allCatNames].sort()) {
    const sec = sectorOf(cat);
    const secPrior = sectors[sec]?.shrunk_median ?? globalMedian;
    const arr = byCategory.get(cat) ?? [];
    const raw = arr.length > 0 ? median(arr)! : null;
    const shrunk =
      raw === null
        ? secPrior
        : (arr.length * raw + cfg.category_prior_k * secPrior) / (arr.length + cfg.category_prior_k);
    categories[cat] = {
      category: cat,
      sector: sec,
      live_count: arr.length,
      raw_median: raw === null ? null : round4(raw),
      sector_prior: round4(secPrior),
      peer_multiple: round4(shrunk),
    };
  }

  const knownAges: number[] = [];
  for (const p of pretokenSet) {
    const d = ageDays(snapshot.as_of, p.listed_at);
    if (d !== null) knownAges.push(d);
  }
  const medianPreAge = Math.round(median(knownAges) ?? cfg.unknown_age_days);

  return {
    global_median: globalMedian,
    live_comp_count: liveComps.length,
    median_pretoken_age_days: medianPreAge,
    sectors,
    categories,
  };
}

/** Evaluates one pre-token protocol's implied launch FDV from snapshot fields and peer benchmarks. */
export function computeImpliedValue(
  p: SnapshotProtocol,
  asOf: string,
  benchmarks: BenchmarkTable,
  cfg: ModelConfig = DEFAULT_CONFIG,
): { implied: number; model: ValuationBreakdown } {
  const cat = p.category ?? 'Other';
  const bench = benchmarks.categories[cat];
  const sector = bench?.sector ?? sectorOf(p.category);
  const peerMultiple = bench?.peer_multiple ?? benchmarks.global_median;
  const peerCompCount = bench?.live_count ?? 0;
  const sectorPrior = bench?.sector_prior ?? benchmarks.global_median;

  const age = ageDays(asOf, p.listed_at);
  const effectiveAge = age ?? benchmarks.median_pretoken_age_days;
  const rawGrowth = p.change_7d !== null && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = round4(clamp(rawGrowth, cfg.growth_floor, cfg.growth_cap));
  const growthMult = round4(1 + (growthPct / 100) * cfg.growth_weight);
  const maturityMult = round4(
    cfg.maturity_floor + (Math.min(Math.max(effectiveAge, 0), cfg.maturity_days) / cfg.maturity_days) * cfg.maturity_range,
  );
  const chainCount = Math.max(1, p.chains.length);
  const chainMult = round4(1 + cfg.chain_weight * Math.min(Math.log2(chainCount), cfg.chain_log_cap));

  const implied = Math.max(1, Math.round(p.tvl_usd * peerMultiple * growthMult * maturityMult * chainMult));
  const lowUsd = Math.max(1, Math.round(implied * 0.65));
  const highUsd = Math.max(implied, Math.round(implied * 1.45));
  const estPool = Math.max(1, Math.round(implied * (cfg.airdrop_alloc_pct / 100)));
  const estYieldPer1k = Math.max(1, Math.round((estPool / Math.max(1, p.tvl_usd)) * 1000));

  return {
    implied,
    model: {
      sector,
      peer_multiple: peerMultiple,
      peer_comp_count: peerCompCount,
      sector_prior: sectorPrior,
      growth_pct: growthPct,
      growth_multiplier: growthMult,
      maturity_multiplier: maturityMult,
      chain_multiplier: chainMult,
      age_days: age,
      low_usd: lowUsd,
      high_usd: highUsd,
      est_airdrop_pool_usd: estPool,
      est_yield_per_1k_usd: estYieldPer1k,
    },
  };
}

/** Classifies a chain's execution gas profile so farm plans quote realistic transaction costs. */
interface ChainGasProfile {
  label: string;
  setupGas: number;
  weeklyGas: number;
  walletNote: string;
}

function gasProfileFor(chain: string): ChainGasProfile {
  const c = chain.toLowerCase();
  if (c === 'ethereum') {
    return {
      label: 'Ethereum L1',
      setupGas: 12,
      weeklyGas: 4,
      walletNote: 'fund a dedicated EVM wallet during off-peak UTC hours (gas ~5-15 gwei)',
    };
  }
  if (
    c.includes('solana') ||
    c.includes('sui') ||
    c.includes('stellar') ||
    c.includes('algorand') ||
    c.includes('tron') ||
    c.includes('aptos') ||
    c.includes('ton') ||
    c.includes('ripple') ||
    c.includes('noble')
  ) {
    return {
      label: `${chain} fast L1`,
      setupGas: 1,
      weeklyGas: 0.25,
      walletNote: `fund a dedicated ${chain} wallet with native gas (<$1 covers dozens of transactions)`,
    };
  }
  if (
    c.includes('base') ||
    c.includes('arbitrum') ||
    c.includes('optimism') ||
    c.includes('polygon') ||
    c.includes('ink') ||
    c.includes('monad') ||
    c.includes('unichain') ||
    c.includes('scroll') ||
    c.includes('linea') ||
    c.includes('avalanche') ||
    c.includes('binance') ||
    c.includes('flare') ||
    c.includes('plume') ||
    c.includes('plasma') ||
    c.includes('berachain') ||
    c.includes('katana') ||
    c.includes('corn') ||
    c.includes('arc') ||
    c.includes('pharos')
  ) {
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

function capitalForTvl(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 250_000_000) return 175;
  if (tvlUsd >= 50_000_000) return 125;
  return 75;
}

function holdDaysFor(age: number | null, change7d: number | null): number {
  let days = age === null ? 45 : age < 120 ? 60 : age < 365 ? 45 : 30;
  if (change7d !== null && change7d >= 15) days = Math.min(60, days + 15);
  return days;
}

/** Derives transparent, snapshot-backed risk flags for a protocol. */
export function assessRisks(p: SnapshotProtocol, age: number | null): string[] {
  const flags: string[] = [];
  if (p.change_7d !== null && p.change_7d <= -10) {
    flags.push(`7d TVL outflow (${p.change_7d.toFixed(1)}%): watch liquidity exits before sizing up`);
  }
  if (p.change_7d !== null && p.change_7d >= 80) {
    flags.push(`Rapid 7d TVL spike (+${p.change_7d.toFixed(0)}%): verify organic stickiness vs mercenary capital`);
  }
  if (age !== null && age < 90) {
    flags.push(`Early contract age (${age}d tracked): limit allocation to smart-contract risk budget`);
  }
  if (age === null) {
    flags.push('Unlisted launch date in snapshot: maturity defaulted to pre-token median');
  }
  if (p.chains.length <= 1) {
    flags.push(`Single-chain concentration (${p.chains[0] ?? 'unknown'}): ecosystem-specific gas & bridge risk`);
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

/** Builds a concrete, category- and chain-calibrated 5-step farm plan derived solely from snapshot fields. */
export function buildFarmPlan(p: SnapshotProtocol, age: number | null, estYieldPer1kUsd: number): FarmPlanSummary {
  const primary = p.chains.length > 0 ? p.chains[0]! : 'its primary chain';
  const secondary = p.chains.length > 1 ? p.chains[1]! : null;
  const gas = gasProfileFor(primary);
  const secGas = secondary ? gasProfileFor(secondary) : gas;
  const capital = capitalForTvl(p.tvl_usd);
  const splitCap = Math.round(capital * 0.35);
  const hold = holdDaysFor(age, p.change_7d);
  const weeks = Math.max(4, Math.round(hold / 7));
  const secSetupGas = Math.max(1, Math.round(secGas.setupGas * (secondary ? 0.85 : 0.6)));
  const estTotalGas = Math.max(1, Math.round(gas.setupGas + secSetupGas + gas.weeklyGas * weeks));
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const estPosReward = Math.max(1, Math.round(((capital + splitCap) / 1000) * estYieldPer1kUsd));

  let strategyTag = 'Core deposit';
  let coreStep: FarmStep;
  let depthStep: FarmStep;
  let cadenceStep: FarmStep;

  if (c.includes('curator')) {
    strategyTag = 'Curated vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC into ${name}'s highest-liquidity curated vault on ${primary}, verifying curator performance fee and market cap utilization.`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Diversify',
      action: secondary
        ? `Allocate an additional $${splitCap} into a second ${name} curated vault on ${secondary} so wallet history spans multiple curated markets and chains.`
        : `Split $${splitCap} into a secondary ${name} collateral vault on ${primary} to qualify for multi-vault depositor tiers.`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Check vault APY and re-deposit or rebalance once every 14 days across ${weeks} weeks to register recurring active epochs without churning gas.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks * 0.6))} gas total`,
      time: `10 min biweekly (${hold}d hold)`,
    };
  } else if (c.includes('allocator')) {
    strategyTag = 'Allocator vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} of USDC or ETH into ${name}'s flagship capital-allocator vault on ${primary} and retain the minted vault receipt token in wallet.`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Compose',
      action: secondary
        ? `Bridge or deploy $${splitCap} on ${secondary} through ${name} and pair the receipt token in an eligible lending or liquidity integration if listed.`
        : `Use ${name}'s receipt token in one ecosystem integration on ${primary} (or add $${splitCap} to a second strategy tier) to stack multiplier points.`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '15 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Verify epoch accruals weekly for ${hold} days and check withdrawal queue cooldowns before scheduling any partial rebalance.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas over ${weeks}w`,
      time: `10 min/week (${hold}d hold)`,
    };
  } else if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    strategyTag = 'Supply + borrow loop';
    coreStep = {
      phase: 'Deploy',
      action: `Supply $${capital} of blue-chip collateral (USDC/ETH) to ${name}'s main market on ${primary} to start accruing supplier share.`,
      cost: `$${capital} collateral + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Borrow',
      action: `Borrow ~35% LTV ($${Math.round(capital * 0.35)}) in stablecoins against your ${name} deposit on ${primary} to qualify for dual supply-and-borrow point tiers while keeping health factor > 2.0.`,
      cost: `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} gas + net borrow spread (~1-3% APR)`,
      time: '10 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Monitor health factor weekly, repay/re-borrow a small tranche every 10-14 days across ${hold} days to keep active borrower timestamps fresh.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas total`,
      time: `10 min/week (${hold}d hold)`,
    };
  } else if (c.includes('dex') || c.includes('liquidity') || c.includes('farm') || c.includes('leveraged')) {
    strategyTag = 'LP + organic swaps';
    coreStep = {
      phase: 'Deploy',
      action: `Provide $${capital} balanced liquidity to ${name}'s highest-volume stable or major pair on ${primary} inside a wide fee range to curb impermanent loss.`,
      cost: `$${capital} LP capital + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Volume',
      action: `Execute 3-4 organic spot swaps ($${Math.round(capital * 0.4)} each) across distinct pools on ${name} (${primary}${secondary ? ` and ${secondary}` : ''}) to build real taker volume.`,
      cost: `~$${Math.max(1, Math.round(capital * 0.005))} swap fees + ~$${Math.max(1, Math.round(gas.weeklyGas * 3))} gas`,
      time: '15 min across week 1',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Harvest LP fees, re-center ranges if needed, and log at least 1 qualifying swap per week across a ${hold}-day continuous LP window.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas + LP fee offset`,
      time: `15 min/week (${hold}d hold)`,
    };
  } else if (c.includes('rwa') || c.includes('stable') || c.includes('cedefi')) {
    strategyTag = 'Yield asset hold';
    coreStep = {
      phase: 'Deploy',
      action: `Verify onboarding eligibility on ${name}, then mint or acquire $${capital} of its yield-bearing RWA/stable asset on ${primary}.`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas/mint fee`,
      time: '20 min setup',
    };
    depthStep = {
      phase: 'Utilize',
      action: secondary
        ? `Hold the ${name} asset on ${primary} and test secondary liquidity or staking on ${secondary} with $${splitCap} to capture cross-chain holder snapshots.`
        : `Stake or wrap $${splitCap} of the ${name} yield asset in its native savings or ecosystem pool on ${primary} rather than leaving it idle.`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Hold continuously across at least ${hold} days of yield-accrual epochs and verify secondary DEX or direct redemption liquidity weekly.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * 2))} gas (low churn)`,
      time: `5 min/week (${hold}d hold)`,
    };
  } else if (c.includes('basis') || c.includes('yield') || c.includes('index')) {
    strategyTag = 'Basis / yield vault';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC into ${name}'s core delta-neutral basis or yield vault on ${primary}, noting current funding rate and maturity date.`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Optimize',
      action: `Split $${splitCap} into a locked or PT/YT yield tranche on ${name} (${primary}${secondary ? `/${secondary}` : ''}) where time-weighted multipliers apply.`,
      cost: `$${splitCap} principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Track funding/yield spread weekly and roll matured positions forward for at least ${hold} days so balances span multiple reward epochs.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas total`,
      time: `10 min/week (${hold}d hold)`,
    };
  } else if (c.includes('derivative') || c.includes('perpetual') || c.includes('prediction') || c.includes('otc')) {
    strategyTag = 'Margin + hedged vol';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit $${capital} USDC margin into ${name} on ${primary} and verify maker/taker fee schedule and liquidation buffers.`,
      cost: `$${capital} margin + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Trade',
      action: `Open low-leverage (1-2x) delta-hedged positions or liquid market orders totaling 4-6x margin volume on ${name} across distinct active markets.`,
      cost: `~$${Math.max(2, Math.round(capital * 0.015))} trading fees + funding spread`,
      time: '20 min week 1',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Maintain active margin and open interest with 1-2 controlled trades per week over ${hold} days to build sustained trader-epoch history.`,
      cost: `~$${Math.max(2, Math.round(gas.weeklyGas * weeks + capital * 0.01))} fees & gas`,
      time: `15 min/week (${hold}d hold)`,
    };
  } else {
    strategyTag = 'Ecosystem stake/use';
    coreStep = {
      phase: 'Deploy',
      action: `Deposit or stake $${capital} of native/USDC capital into ${name}'s primary contract on ${primary} and keep the receipt position active.`,
      cost: `$${capital} principal + ~$${gas.setupGas} gas`,
      time: '15 min setup',
    };
    depthStep = {
      phase: 'Engage',
      action: secondary
        ? `Perform a secondary $${splitCap} interaction on ${name} via ${secondary} so your wallet registers multi-chain protocol usage.`
        : `Complete a secondary protocol interaction (delegate, claim/compound, or test governance/routing) on ${name} (${primary}) to avoid single-tx flags.`,
      cost: `$${splitCap} optional principal + ~$${secSetupGas} gas`,
      time: '10 min setup',
    };
    cadenceStep = {
      phase: 'Cadence',
      action: `Log one onchain maintenance action every 7-14 days and hold through at least ${hold} days of continuous protocol snapshots.`,
      cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas over ${weeks}w`,
      time: `10 min/week (${hold}d hold)`,
    };
  }

  const setupStep: FarmStep = {
    phase: 'Prep',
    action: `On ${primary}, ${gas.walletNote}; keep hardware/seed backup offline and isolate farming approvals for ${name}.`,
    cost: `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} initial gas reserve`,
    time: '5 min prep',
  };

  const verifyStep: FarmStep = {
    phase: 'Verify',
    action:
      p.change_7d !== null && p.change_7d <= -10
        ? `Because ${name}'s 7d TVL moved ${p.change_7d.toFixed(1)}%, verify exit liquidity before unwinding; check ${name}'s official points page (illustrative ~\$${estPosReward} share on \$${capital + splitCap} at 7% alloc).`
        : `Before unwinding after day ${hold}, verify ${name}'s official points/rewards tracker (illustrative ~\$${estPosReward} pro-rata share on \$${capital + splitCap} at 7% alloc) and archive tx hashes.`,
    cost: '$0 verification (normal unwind gas only)',
    time: '10 min at exit',
  };

  return {
    capital_usd: capital,
    est_gas_usd: estTotalGas,
    hold_days: hold,
    primary_chain: primary,
    secondary_chain: secondary,
    strategy_tag: strategyTag,
    steps: [setupStep, coreStep, depthStep, cadenceStep, verifyStep],
  };
}

/** Formats one FarmStep as a concise, gate-compliant string (20..600 chars). */
export function formatFarmStep(step: FarmStep): string {
  let s = `[${step.phase}] ${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep position active through snapshot.`;
  return s;
}

/** Builds the complete ranked board and compact dashboard payload from snapshot.json. */
export function buildRadar(
  snapshot: Snapshot,
  cfg: ModelConfig = DEFAULT_CONFIG,
): { board: BoardRow[]; radar: RadarData } {
  const bySlug = new Map<string, SnapshotProtocol>(snapshot.protocols.map((p) => [p.slug, p]));
  const wlSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, { p: SnapshotProtocol; tier: 'watchlist' | 'early' }>();

  // 1. Floor: 100% of snapshot.watchlist
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, { p, tier: 'watchlist' });
  }

  // 2. Early discovery: every clean pre-token protocol below the watchlist floor
  const cleanEarly = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isCleanPreToken(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of cleanEarly) chosen.set(p.slug, { p, tier: 'early' });

  // 3. Safety net for hypothetical small snapshots: ensure >= 100 rows if snapshot allows
  if (chosen.size < MIN_BOARD_ROWS) {
    const fallback = snapshot.protocols
      .filter((p) => !chosen.has(p.slug) && isPreToken(p) && p.category !== 'CEX' && !VERSIONED_NAME.test(p.name))
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    for (const p of fallback) {
      if (chosen.size >= MIN_BOARD_ROWS) break;
      chosen.set(p.slug, { p, tier: 'early' });
    }
  }

  const chosenProtos = [...chosen.values()].map((x) => x.p);
  const benchmarks = computeBenchmarks(snapshot, chosenProtos, cfg);

  const scored = [...chosen.values()].map(({ p, tier }) => {
    const { implied, model } = computeImpliedValue(p, snapshot.as_of, benchmarks, cfg);
    const plan = buildFarmPlan(p, model.age_days, model.est_yield_per_1k_usd);
    const risks = assessRisks(p, model.age_days);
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
    implied_value_usd: s.implied,
    model: s.model,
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
    tier: s.tier,
    implied_value_usd: s.implied,
    peer_multiple: s.model.peer_multiple,
    peer_comp_count: s.model.peer_comp_count,
    growth_multiplier: s.model.growth_multiplier,
    maturity_multiplier: s.model.maturity_multiplier,
    chain_multiplier: s.model.chain_multiplier,
    low_usd: s.model.low_usd,
    high_usd: s.model.high_usd,
    est_airdrop_pool_usd: s.model.est_airdrop_pool_usd,
    est_yield_per_1k_usd: s.model.est_yield_per_1k_usd,
    capital_usd: s.plan.capital_usd,
    est_gas_usd: s.plan.est_gas_usd,
    hold_days: s.plan.hold_days,
    strategy_tag: s.plan.strategy_tag,
    risk_flags: s.risks,
  }));

  const allLive = snapshot.protocols.filter((p) => !isPreToken(p));
  const live: LiveRow[] = allLive
    .filter((p) => !EXCLUDED_CATEGORIES.has(p.category ?? '') && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_TABLE_LIMIT)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      sector: sectorOf(p.category),
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));

  const totalPreToken = snapshot.protocols.filter(isPreToken).length;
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
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: earlySize,
    live_total: allLive.length,
    excluded_pretoken: Math.max(0, totalPreToken - board.length),
    total_board_tvl_usd: totalBoardTvl,
    total_implied_fdv_usd: totalImpliedFdv,
    rows,
    live,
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
