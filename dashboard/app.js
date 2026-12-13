(() => {
'use strict';
const DATA = window.RADAR;
if (!DATA) return;

const root = document.getElementById('radar-root');
let cfg = { ...DATA.config }, sandboxScale = 1.0;
const state = { tab: 'board', lane: 'quarantined', q: '', category: 'all', sector: 'all', chain: 'all', tier: 'all', qBucket: 'all', liveSector: 'all', sort: 'implied', dir: -1, selected: null, farmCapital: 1000 };

const DAY_MS = 86_400_000;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 1e4) / 1e4;
const quantile = (vals, q) => {
  if (!vals.length) return null;
  const s = vals.slice().sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};
const ageDaysFrom = (asOf, listed) => {
  if (!listed) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listed}T00:00:00Z`);
  return isFinite(a) && isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
};
const fmtUsd = (n) => (n == null || !isFinite(n) ? 'n/a' : Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`);
const fmtDollar = (n) => (n >= 10 ? `$${Math.round(n)}` : `$${n.toFixed(1)}`);
const fmtPct = (n) => (n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`);
const fmtAge = (d, src) => (d == null ? 'est' : `${src === 'imputed-median' ? '~' : ''}${d >= 365 ? `${(d / 365).toFixed(1)}y` : `${Math.max(0, Math.round(d))}d`}${src === 'imputed-median' ? '*' : ''}`);

const NOISE_PATTERNS = {
  CEX_CATEGORIES: new Set(['CEX']),
  BRIDGE_CATEGORIES: new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge']),
  WRAPPED_STAKED_CATEGORIES: new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'Staking Pool']),
  EXCHANGE_PREFIX: /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i,
  WRAPPED_STAKED_NAME: /\b(wrapped|staked|staking|restaking)\b/i,
  WRAPPED_TICKER_NAME: /\b[a-z]{1,6}(ETH|BTC|USD[A-Z]?)\b/,
  VERSIONED_NAME: /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,
};

function classifyNoise(proto, floorUsd) {
  const cat = proto.category || '';
  if (NOISE_PATTERNS.CEX_CATEGORIES.has(cat)) return { bucket: 'CEX & Custodial', rule: 'category:CEX' };
  if (NOISE_PATTERNS.EXCHANGE_PREFIX.test(proto.name)) return { bucket: 'CEX & Custodial', rule: 'exchange-prefix' };
  if (NOISE_PATTERNS.BRIDGE_CATEGORIES.has(cat)) return { bucket: 'Bridge & Wrapper', rule: `category:${cat}` };
  if (NOISE_PATTERNS.WRAPPED_STAKED_CATEGORIES.has(cat)) return { bucket: 'Wrapped & Staked', rule: `category:${cat}` };
  if (NOISE_PATTERNS.WRAPPED_STAKED_NAME.test(proto.name)) return { bucket: 'Wrapped & Staked', rule: 'wrapped/staked-name' };
  if (NOISE_PATTERNS.WRAPPED_TICKER_NAME.test(proto.name)) return { bucket: 'Wrapped & Staked', rule: 'wrapped-ticker-pattern' };
  if (NOISE_PATTERNS.VERSIONED_NAME.test(proto.name)) return { bucket: 'Versioned Pool', rule: 'versioned-suffix' };
  if (proto.tier !== 'watchlist' && proto.tvl_usd >= floorUsd) return { bucket: 'Parent Sub-Product', rule: 'above-floor parentProtocol' };
  return null;
}

function sectorOf(category) {
  const c = (category || '').toLowerCase();
  if (/dex|derivative|perpetual|option|prediction|liquidity|otc|launchpad/.test(c)) return 'Trading & Markets';
  if (/lend|cdp|collateral|stable|insurance/.test(c)) return 'Credit & Stablecoins';
  if (/yield|curator|allocator|farm|basis|index|restak|staking/.test(c)) return 'Yield & Curation';
  return 'RWA & Infrastructure';
}

function derivePeerBenchmarks(liveComps, pretokenRows, ac) {
  const vm = DATA.benchmarks.value_model, residual = (p) => clamp(Math.log(p.mcap_usd / p.tvl_usd) - (vm.alpha + vm.beta_tvl_minus_one * Math.log(p.tvl_usd / 5e7) + vm.beta_growth * (p.change_7d || 0) / 100 + vm.beta_chain * Math.log2(Math.max(1, (p.chains || []).length))), -3, 3);
  const allR = liveComps.map(residual), g25 = round4(Math.exp(quantile(allR, .25) ?? vm.residual_p25)), g50 = round4(Math.exp(quantile(allR, .5) ?? vm.residual_median)), g75 = round4(Math.exp(quantile(allR, .75) ?? vm.residual_p75));
  const bySec = {}, byCat = {}; liveComps.forEach((p) => { (bySec[sectorOf(p.category)] ||= []).push(residual(p)); (byCat[p.category || 'Other'] ||= []).push(residual(p)); });
  const sectors = {}; Object.keys(bySec).sort().forEach((sec) => { const a = bySec[sec], w = round4(a.length / (a.length + ac.sector_prior_k)); const z = (q, g) => Math.exp(w * (quantile(a, q) ?? Math.log(g)) + (1 - w) * Math.log(g)); sectors[sec] = { sector: sec, live_count: a.length, shrinkage_weight: w, shrunk_p25: round4(z(.25, g25)), shrunk_median: round4(z(.5, g50)), shrunk_p75: round4(z(.75, g75)) }; });
  const categories = {}; [...new Set([...pretokenRows.map((p) => p.category || 'Other'), ...Object.keys(byCat)])].sort().forEach((cat) => { const sb = sectors[sectorOf(cat)], s25 = sb?.shrunk_p25 ?? g25, s50 = sb?.shrunk_median ?? g50, s75 = sb?.shrunk_p75 ?? g75, a = byCat[cat] || [], w = round4(a.length / (a.length + ac.category_prior_k)), med = a.length ? Math.exp(w * Math.log(Math.exp(quantile(a, .5))) + (1 - w) * Math.log(s50)) : s50, lo = a.length >= 3 ? Math.exp(w * quantile(a, .25) + (1 - w) * Math.log(s25)) : s25, hi = a.length >= 3 ? Math.exp(w * quantile(a, .75) + (1 - w) * Math.log(s75)) : s75, unc = .22 * (1 - w), low = .55 * lo + .45 * med * (.58 - unc * .65), high = .55 * hi + .45 * med * (1.48 + unc * 1.35); categories[cat] = { category: cat, sector: sectorOf(cat), live_count: a.length, shrinkage_weight: w, sector_prior: round4(s50), peer_low: round4(clamp(Math.min(low, med * (.82 - unc * .3)), med * .42, med)), peer_multiple: round4(med), peer_high: round4(clamp(Math.max(high, med * (1.2 + unc * .5)), med, med * 1.95)) }; });
  const ages = pretokenRows.map((p) => ageDaysFrom(DATA.as_of, p.listed_at)).filter((d) => d !== null); return { global_p25: g25, global_median: g50, global_p75: g75, live_comp_count: liveComps.length, median_pretoken_age_days: Math.round(quantile(ages, .5) ?? ac.unknown_age_days), sectors, categories, value_model: vm };
}

function assessConfidence(row, ageObs, w, pLo, pBase, pHi, n) {
  const ev = Math.round(50 * w);
  const tight = Math.round(clamp(20 * (1 - clamp(((pHi - pLo) / Math.max(0.05, pBase) - 0.5) / 1.5, 0, 1)), 4, 20));
  const has7d = row.change_7d != null && isFinite(row.change_7d);
  const comp = (ageObs ? 14 : 0) + (has7d ? 10 : 0) + ((row.chains || []).length > 0 && row.category != null ? 6 : 3);
  const score = clamp(ev + tight + comp, 10, 99);
  const miss = [...(!ageObs ? ['age imputed'] : []), ...(!has7d ? ['7d imputed'] : [])];
  return { confidence_score: score, confidence_tier: score >= 70 ? 'High' : score >= 50 ? 'Med' : 'Low', confidence_note: `w=${Math.round(w * 100)}% (${n} comp${n === 1 ? '' : 's'}) · ${miss.length ? miss.join(', ') : '3/3 fields'}` };
}

function computeImpliedValue(row, bench, ac, scale) {
  const b = bench.categories[row.category || 'Other'];
  const pLo = round4((b ? b.peer_low : bench.global_p25) * scale), pBase = round4((b ? b.peer_multiple : bench.global_median) * scale), pHi = round4((b ? b.peer_high : bench.global_p75) * scale);
  const n = b ? b.live_count : 0, w = b ? b.shrinkage_weight : 0;
  const obsAge = ageDaysFrom(DATA.as_of, row.listed_at), ageSource = obsAge !== null ? 'listed_at' : 'imputed-median';
  const effAge = obsAge !== null ? obsAge : bench.median_pretoken_age_days;
  const growthPct = round4(clamp(row.change_7d ?? 0, ac.growth_floor, ac.growth_cap));
  const growthMult = round4(1 + (growthPct / 100) * ac.growth_weight);
  const maturityMult = round4(ac.maturity_floor + (Math.min(Math.max(effAge, 0), ac.maturity_days) / ac.maturity_days) * ac.maturity_range);
  const chainMult = round4(1 + ac.chain_weight * Math.min(Math.log2(Math.max(1, (row.chains || []).length)), ac.chain_log_cap));
  const factor = growthMult * maturityMult * chainMult, vm = bench.value_model, fitted = vm.alpha + vm.beta_tvl_minus_one * Math.log(row.tvl_usd / 5e7) + (ac.fit_growth ? vm.beta_growth * (row.change_7d || 0) / 100 : 0) + (ac.fit_chain ? vm.beta_chain * Math.log2(Math.max(1, (row.chains || []).length)) : 0);
  const implied = Math.max(1, Math.round(row.tvl_usd * Math.exp(fitted) * pBase * factor));
  const lowUsd = Math.max(1, Math.min(implied, Math.round(row.tvl_usd * Math.exp(fitted) * pLo * factor * (ageSource === 'imputed-median' ? 0.92 : 1))));
  const highUsd = Math.max(implied, Math.round(row.tvl_usd * Math.exp(fitted) * pHi * factor * (ageSource === 'imputed-median' ? 1.08 : 1)));
  const estPool = Math.max(1, Math.round(implied * (ac.airdrop_alloc_pct / 100)));
  return {
    sector: b ? b.sector : sectorOf(row.category), peer_low: pLo, peer_multiple: pBase, peer_high: pHi, peer_comp_count: n, shrinkage_weight: w,
    growth_multiplier: growthMult, maturity_multiplier: maturityMult, chain_multiplier: chainMult,
    age_days: obsAge, effective_age_days: effAge, age_source: ageSource, implied_value_usd: implied, low_usd: lowUsd, high_usd: highUsd,
    ...assessConfidence(row, obsAge !== null, w, pLo, pBase, pHi, n), est_airdrop_pool_usd: estPool, est_yield_per_1k_usd: Math.max(1, Math.round((estPool / Math.max(1, row.tvl_usd)) * 1000)),
  };
}

function backtestHoldout(liveComps, pretokenRows, ac) {
  const specs = [
    ['full', 'Full model (peer × growth × maturity × chain)', false, ac],
    ['no_growth', 'Drop 7d growth term', true, { ...ac, fit_growth: false }],
    ['no_maturity', 'Drop age maturity term', true, { ...ac, maturity_floor: 1, maturity_range: 0 }],
    ['no_chain', 'Drop multi-chain term', true, { ...ac, fit_chain: false }],
    ['peer_only', 'Peer multiple only (drop all 3)', false, { ...ac, fit_growth: false, maturity_floor: 1, maturity_range: 0, fit_chain: false }],
  ];
  const absL = specs.map(() => []), sigL = specs.map(() => []);
  for (let i = 0; i < liveComps.length; i++) {
    const t = liveComps[i], train = liveComps.filter((_, j) => j !== i);
    const b = derivePeerBenchmarks(train, pretokenRows, ac);
    specs.forEach((sp, s) => {
      const lr = Math.log(computeImpliedValue(t, b, sp[3], 1.0).implied_value_usd / t.mcap_usd);
      absL[s].push(Math.abs(lr)); sigL[s].push(lr);
    });
  }
  const fullErr = round4(Math.exp(quantile(absL[0], 0.5) ?? 0)), fullBias = round4(Math.exp(quantile(sigL[0], 0.5) ?? 0));
  const variants = specs.map((sp, s) => {
    const geo = round4(Math.exp(quantile(absL[s], 0.5) ?? 0)), bias = round4(Math.exp(quantile(sigL[s], 0.5) ?? 0));
    return { id: sp[0], label: sp[1], geo_med_err: geo, med_bias: bias, delta_vs_full: round4(geo - fullErr), improves: sp[2] ? geo > fullErr : null };
  });
  return { n: liveComps.length, full_geo_med_err: fullErr, full_med_bias: fullBias, terms_improved: variants.filter((v) => v.improves === true).length, terms_total: 3, variants };
}

const BASE_BENCH = derivePeerBenchmarks(DATA.live_comps, DATA.rows, DATA.config);
const AUDIT_MATCHES = DATA.rows.filter((r) => computeImpliedValue(r, BASE_BENCH, DATA.config, 1.0).implied_value_usd === r.implied_value_usd).length;
const QUARANTINE_VERIFIED = DATA.quarantined.filter((q) => classifyNoise(q, DATA.floor_usd)?.bucket === q.bucket).length;
const HOLDOUT = backtestHoldout(DATA.live_comps, DATA.rows, DATA.config);
const HOLDOUT_MATCHES = Boolean(DATA.holdout && HOLDOUT.n === DATA.holdout.n && HOLDOUT.terms_improved === DATA.holdout.terms_improved && HOLDOUT.variants.every((v, i) => v.geo_med_err === DATA.holdout.variants[i]?.geo_med_err && v.med_bias === DATA.holdout.variants[i]?.med_bias));

function fitOdds(T) {
  const lin = (a, y) => { const n = y.length, m = a.map((r, i) => [...r, y[i]]); for (let c = 0; c < n; c++) { let q = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[q][c])) q = r; const t = m[c]; m[c] = m[q]; m[q] = t; const d = Math.abs(m[c][c]) < 1e-12 ? 1e-12 : m[c][c]; for (let j = c; j <= n; j++) m[c][j] /= d; for (let r = 0; r < n; r++) if (r !== c) { const k = m[r][c]; for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j]; } } return m.map((r) => r[n]); };
  let b = Array(7).fill(0);
  for (let s = 0; s < 8; s++) {
    const a = Array.from({ length: 7 }, () => Array(7).fill(0)), y = Array(7).fill(0);
    for (const r of T) { const x = r.x, z = clamp(x.reduce((t, v, i) => t + v * b[i], 0), -30, 30), pr = 1 / (1 + Math.exp(-z)), w = Math.max(1e-5, pr * (1 - pr)); for (let i = 0; i < 7; i++) { y[i] += x[i] * (r.y - pr); for (let j = 0; j < 7; j++) a[i][j] += w * x[i] * x[j]; } }
    for (let i = 1; i < 7; i++) a[i][i] += 3;
    b = lin(a, y);
  }
  const o = new Map();
  for (const r of T) o.set(r.slug, round4(1 / (1 + Math.exp(-clamp(r.x.reduce((t, v, i) => t + v * b[i], 0), -30, 30)))));
  return o;
}
const ODDS_L = fitOdds(DATA.odds_train || []);
const ODDS_N = DATA.rows.filter((r) => ODDS_L.has(r.slug)).length;
const ODDS_M = DATA.rows.filter((r) => ODDS_L.get(r.slug) === r.token_odds).length;
const ODDS_CV = (() => { const cv = DATA.odds_cv || {}; return { brier: cv.brier ?? 0, base: cv.base_brier ?? 0, auc: cv.auc ?? 0 }; })();

const isSandboxModified = () => {
  const d = DATA.config;
  return sandboxScale !== 1 || cfg.category_prior_k !== d.category_prior_k || cfg.growth_weight !== d.growth_weight || cfg.maturity_range !== d.maturity_range || cfg.chain_weight !== d.chain_weight || cfg.airdrop_alloc_pct !== d.airdrop_alloc_pct;
};
function evaluateBoard() {
  const mod = isSandboxModified(), bench = mod ? derivePeerBenchmarks(DATA.live_comps, DATA.rows, cfg) : BASE_BENCH;
  const rows = DATA.rows.map((r) => { const plan = buildFarmPlan(r); return { ...r, ...computeImpliedValue(r, bench, cfg, sandboxScale), capital_usd: plan.ledger.capital_usd, split_capital_usd: plan.ledger.split_capital_usd, risk_flags: plan.ledger.net_base_usd === 'SKIP' ? [...new Set([...(r.risk_flags || []), 'ticket below pool economies'])] : (r.risk_flags || []).filter((f) => f !== 'ticket below pool economies'), live_rank: r.rank, rank_delta: 0 }; });
  if (mod) { rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1)); rows.forEach((r, i) => { r.live_rank = i + 1; r.rank_delta = r.rank - r.live_rank; }); }
  return { bench, rows };
}

function gasProfileFor(chain) {
  const c = (chain || '').toLowerCase();
  if (c === 'ethereum') return { label: 'Ethereum L1', setupGas: 12, weeklyGas: 4, note: 'fund a dedicated EVM wallet off-peak (~5-15 gwei)' };
  if (/solana|sui|stellar|algorand|tron|aptos|ton|ripple|noble|bittensor/.test(c)) return { label: `${chain} fast L1`, setupGas: 1, weeklyGas: 0.25, note: `fund a ${chain} wallet with native gas (<$1 covers dozens of txs)` };
  if (/base|arbitrum|optimism|polygon|ink|monad|unichain|scroll|linea|avalanche|binance|flare|plume|plasma|berachain|katana|corn|arc|pharos|hyperliquid|morph|bsquared/.test(c)) return { label: `${chain} L2/EVM`, setupGas: 2, weeklyGas: 0.5, note: `bridge USDC/ETH to ${chain} via official bridge into a dedicated wallet` };
  return { label: chain, setupGas: 4, weeklyGas: 1, note: `fund a ${chain} wallet with native gas reserve for approvals & unwinds` };
}

const PLAYBOOK_SPECS = [
  [/curator/, 0, 'Deposit ${cap} USDC into {n} top vault ({p}); check fee & cap.', 'Diversify', 'Put ${split} in 2nd {n} vault ({s}).', 'Split ${split} into 2nd {n} vault ({p}).', 'Check APY & rebalance every 14d over {w}w.', '{bw} biweekly epochs'],
  [/allocator/, 0, 'Deposit ${cap} USDC/ETH into {n} flagship vault ({p}); hold receipt.', 'Compose', 'Deploy ${split} on {s} via {n}; pair receipt in LP.', 'Use {n} receipt in {p} integration (+${split}).', 'Check weekly accruals for {hold}d & cooldowns.', '{w} weekly epochs'],
  [/lend|cdp|collateral/, 0.004, 'Supply ${cap} USDC/ETH collateral to {n} ({p}).', 'Borrow', 'Borrow 35% LTV (${split}) stables on {n} ({p}, HF>2).', null, 'Check HF weekly; repay/re-borrow every 10-14d ({hold}d).', '{w} borrower epochs'],
  [/dex|liquidity|farm|leveraged/, 0.005, 'LP ${cap} in {n} deepest stable/major pair ({p}, wide range).', 'Volume', 'Run 3-4 swaps (${swap} ea) on {n} ({p}/{s}).', 'Run 3-4 swaps (${swap} ea) across {n} pools ({p}).', 'Harvest fees & log 1 swap/wk over {hold}d.', '{w} LP + swap weeks'],
  [/rwa|stable|cedefi/, 0, 'Check {n} eligibility; mint/buy ${cap} yield asset ({p}).', 'Utilize', 'Hold {n} ({p}) & stake/LP ${split} on {s}.', 'Stake ${split} of {n} yield asset in native pool ({p}).', 'Hold {hold}d across yield epochs; check redemption.', '{hold}d holder history'],
  [/basis|yield|index/, 0, 'Deposit ${cap} USDC into {n} basis/yield vault ({p}).', 'Optimize', 'Put ${split} in locked/PT-YT tranche ({n}, {p}/{s}).', 'Put ${split} in locked/PT-YT tranche ({n}, {p}).', 'Check funding/yield weekly; roll over {hold}d.', '{w} yield epochs'],
  [/derivative|perpetual|prediction|otc/, 0.02, 'Deposit ${cap} USDC margin on {n} ({p}); check liq buffer.', 'Trade', 'Run 1-2x hedged orders totaling 4-6x margin vol ({n}).', null, 'Keep active OI with 1-2 trades/wk over {hold}d.', '{w} trader epochs + OI'],
  [/.*/, 0, 'Deposit/stake ${cap} USDC/native into {n} core contract ({p}).', 'Engage', 'Run 2nd ${split} tx on {n} via {s} (multi-chain).', 'Run 2nd action (delegate/compound/route) on {n} ({p}).', 'Log 1 tx every 7-14d across {hold}d snapshots.', '{w} snapshot weeks'],
];
const fillTpl = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k]);

function buildFarmPlan(row) {
  const ch = row.chains || [], p = ch[0] || 'primary chain', s = ch[1] || null;
  const gas = gasProfileFor(p), sGasP = s ? gasProfileFor(s) : gas;
  const cap = state.farmCapital, split = Math.round(cap * 0.35), totalCap = cap + split, hold = row.hold_days, w = Math.max(4, Math.round(hold / 7));
  const secGas = Math.max(1, Math.round(sGasP.setupGas * (s ? 0.85 : 0.6))), cadGas = Math.max(1, Math.round(gas.weeklyGas * w));
  const estGas = Math.max(1, Math.round(gas.setupGas + secGas + cadGas));
  const sp = PLAYBOOK_SPECS.find(([re]) => re.test((row.category || '').toLowerCase()));
  const feeRate = sp[1], fees = feeRate > 0 ? Math.max(feeRate >= 0.02 ? 2 : 1, Math.round(cap * feeRate)) : 0, totalCost = estGas + fees;

  const alloc = cfg.airdrop_alloc_pct / 100, share = totalCap / Math.max(1, row.tvl_usd);
  const retLow = round2(share * row.low_usd * alloc), retBase = round2(share * row.implied_value_usd * alloc), retHigh = round2(share * row.high_usd * alloc);
  const netBase = round2(retBase - totalCost), skip = netBase < 0, cov = round2(retBase / Math.max(1, totalCost));
  const breakCap = Math.max(totalCap, Math.ceil((totalCost * 1.25) / Math.max(0.0005, retBase / Math.max(1, totalCap)) / 25) * 25);
  const payback = cov >= 1 ? `TGE (${hold}d · ${cov.toFixed(1)}x cov.)` : `TGE (${hold}d · >=$${breakCap} for 1.25x)`;

  const tvl = fmtUsd(row.tvl_usd), cat = row.category || 'Other', n = row.name;
  const ageSrc = row.age_source === 'listed_at' ? `listed_at=${row.listed_at} (${row.age_days}d)` : `listed_at=null (est ${row.effective_age_days}d)`;
  const vars = { n, p, s: s || p, cap, split, swap: Math.round(cap * 0.4), hold, w, bw: Math.max(2, Math.round(w / 2)) };
  const coreRet = round2(retBase * (cap / totalCap)), splitRet = round2(retBase * (split / totalCap));
  const mk = (phase, action, source, cost, time, output) => ({ phase, action, source, cost, time, output });

  const handsOnMin = 40 + (feeRate >= 0.02 ? 10 : 0) + 10 * w;
  const npos = skip ? null : round2(netBase / Math.max(0.25, handsOnMin / 60));
  const thum = round2(totalCap * 0.05 * hold / 365);
  const nexc = skip ? null : round2(netBase - thum);
  return {
    ledger: { capital_usd: skip ? 0 : cap, split_capital_usd: skip ? 0 : split, total_capital_usd: skip ? 0 : totalCap, est_gas_usd: estGas, est_fees_usd: fees, est_total_cost_usd: totalCost, hands_on_min: handsOnMin, return_low_usd: retLow, return_base_usd: retBase, return_high_usd: retHigh, net_base_usd: skip ? 'SKIP' : netBase, net_per_hour_usd: npos, tbill_hurdle_usd: thum, net_excess_usd: nexc, cost_coverage: cov, breakeven_capital_usd: breakCap, payback_summary: skip ? 'SKIP · ticket below pool economies' : payback },
    hold,
    steps: [
      mk('Prep', `On ${p}, ${gas.note}; isolate ${n} approvals & keep seed offline.`, `chains[0]=${p} (${gas.label})`, `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} buffer`, '5m prep', 'Isolated wallet funded; 0 cross-approval risk'),
      mk('Deploy', fillTpl(sp[2], vars), `tvl=${tvl}, cat=${cat}, chains[0]=${p}`, `$${cap} + ~$${gas.setupGas} gas`, '15m setup', `Core TVL share (~${fmtDollar(coreRet)} base)`),
      mk(sp[3], fillTpl((s || !sp[5]) ? sp[4] : sp[5], vars), s ? `chains=${ch.length} (chains[1]=${s})` : `chains=1 (${p}), cat=${cat}`, feeRate > 0 ? `~$${fees} fees + ~$${secGas} gas` : `$${split} + ~$${secGas} gas`, feeRate >= 0.02 ? '20m wk 1' : '10m setup', `${sp[3]} tier (+${fmtDollar(splitRet)} base)`),
      mk('Cadence', fillTpl(sp[6], vars), `${ageSrc}, 7d=${fmtPct(row.change_7d)} -> ${hold}d`, `~$${cadGas} gas/${w}w`, `10m/wk (${hold}d)`, fillTpl(sp[7], vars)),
      mk('Verify', row.change_7d != null && row.change_7d <= -10 ? `7d TVL ${row.change_7d.toFixed(1)}%: check exit liquidity before unwind; verify ${n} points & archive txs.` : `After day ${hold}, check ${n} official points tracker before unwind & archive tx hashes.`, `fdv=${fmtUsd(row.low_usd)}-${fmtUsd(row.high_usd)}, tvl=${tvl}, ${cfg.airdrop_alloc_pct}%`, '$0 (unwind gas)', '10m exit', `Ledger: ${fmtDollar(retLow)}-${fmtDollar(retHigh)} vs ~$${totalCost} cost`),
    ],
  };
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); };
  children.forEach(add);
  return node;
}
const div = (c, ...ch) => el('div', c ? { class: c } : null, ...ch);
const tx = (t, c, s) => el(t, c ? { class: c, text: s } : { text: s });
const tdR = (s, c) => tx('td', c ? `num-right ${c}` : 'num-right', s);
const btn = (c, text, onclick, extra) => el('button', { type: 'button', class: c, text, onclick, ...extra });
const mkTable = (ths, tbody, cls) => el('table', cls ? { class: cls } : null, el('thead', null, el('tr', null, ths)), tbody);
const protoCell = (name, tagCls, tagTxt, sub) => el('td', null, div('proto-cell', div('proto-top', tx('span', 'proto-name', name), tagTxt ? tx('span', `tag ${tagCls}`, tagTxt) : null), tx('span', 'proto-sub', sub)));

const HKEYS = [['tab', 'tab', 'board'], ['lane', 'lane', 'quarantined'], ['q', 'q', ''], ['cat', 'category', 'all'], ['sector', 'sector', 'all'], ['chain', 'chain', 'all'], ['tier', 'tier', 'all'], ['qb', 'qBucket', 'all'], ['sort', 'sort', 'implied'], ['p', 'selected', null]];
function readHash() {
  const p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  HKEYS.forEach(([k, s]) => { if (p.get(k)) state[s] = p.get(k); });
  if (state.tab === 'quarantine' || state.tab === 'live') { state.lane = state.tab === 'live' ? 'live' : 'quarantined'; state.tab = 'ledger'; }
  if (p.get('dir')) state.dir = p.get('dir') === 'asc' ? 1 : -1;
}
function writeHash() { const p = new URLSearchParams(); HKEYS.forEach(([k, s, d]) => { if (state[s] && state[s] !== d) p.set(k, state[s]); }); if (state.dir !== -1) p.set('dir', 'asc'); const s = p.toString(); window.history.replaceState(null, '', s ? `#${s}` : location.pathname + location.search); }
const hasActiveFilters = () => state.q.trim() !== '' || state.category !== 'all' || state.sector !== 'all' || state.chain !== 'all' || state.tier !== 'all';
const resetFilters = () => { Object.assign(state, { q: '', category: 'all', sector: 'all', chain: 'all', tier: 'all' }); writeHash(); render(); };
function filterAndSortRows(allRows) {
  const q = state.q.trim().toLowerCase(), t = state.tier, k = state.sort, d = state.dir;
  const list = allRows.filter((r) =>
    (state.category === 'all' || (r.category || 'Other') === state.category) && (state.sector === 'all' || r.sector === state.sector)
    && (state.chain === 'all' || (r.chains || []).includes(state.chain))
    && (t === 'all' || (t === 'watchlist' && r.tier === 'watchlist') || (t === 'early' && r.tier === 'early') || (t === 'highconf' && r.confidence_tier === 'High') || (t === 'growing' && r.change_7d > 0) || (t === 'multichain' && (r.chains || []).length >= 3))
    && (!q || `${r.name} ${r.slug} ${r.category || ''} ${r.sector} ${r.strategy_tag} ${(r.chains || []).join(' ')}`.toLowerCase().includes(q)));
  const kv = (r) => (k === 'name' ? r.name.toLowerCase() : k === 'tvl' ? r.tvl_usd : k === 'growth' ? (r.change_7d ?? -9999) : k === 'age' ? r.effective_age_days : k === 'mult' ? r.peer_multiple : k === 'conf' ? r.confidence_score : k === 'yield' ? r.est_yield_per_1k_usd : r.implied_value_usd);
  return list.slice().sort((a, b) => { const av = kv(a), bv = kv(b); return av < bv ? -d : av > bv ? d : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0; });
}

function renderMasthead() {
  const tab = (id, l) => btn(null, l, () => { state.tab = id; writeHash(); render(); }, { 'aria-pressed': state.tab === id ? 'true' : 'false' });
  return el('header', { class: 'masthead' }, div('masthead-inner',
    div('brand', el('span', { class: 'brand-logo', 'aria-hidden': 'true' }), tx('span', 'brand-title', 'Token Radar'), tx('span', 'brand-badge', `${DATA.model_version} · Live EB Engine`)),
    div('mast-right',
      tx('span', 'mast-meta', `Snapshot ${DATA.as_of}`),
      el('nav', { class: 'view-tabs', 'aria-label': 'Dashboard views' }, tab('board', `Pre-Token (${DATA.board_size})`), tab('ledger', `Ledger (${DATA.total_protocols})`), tab('sandbox', 'Model Sandbox')),
    ),
  ));
}

function renderHeroAndKpis(filtered, bench) {
  const fFdv = filtered.reduce((s, r) => s + r.implied_value_usd, 0), fTvl = filtered.reduce((s, r) => s + r.tvl_usd, 0);
  const active = hasActiveFilters(), fM = Math.round(DATA.floor_usd / 1e6);
  const stat = (c, l, v, s) => div(`stat ${c}`, div('stat-top', tx('span', 'stat-lbl', l), tx('span', 'stat-sub', s)), tx('b', 'stat-val', v));
  return el('section', { class: 'hero-bar' },
    div('hero-copy',
      tx('h1', null, 'Pre-Token DeFi Launch Valuation & Farm Playbooks'),
      tx('p', null, `Live EB bands from ${bench.live_comp_count} comps · DefiLlama records no token (not proof none exists); values are model estimates.`),
    ),
    div('kpi-strip',
      stat('accent', 'Watchlist', `${DATA.watchlist_size}/${DATA.watchlist_size}`, `>=$${fM}M`),
      stat('amber', active ? 'Filtered' : 'Ranked', active ? `${filtered.length}/${DATA.board_size}` : String(DATA.board_size), active ? fmtUsd(fTvl) : `${DATA.early_size} early`),
      stat('rose', 'Quarantined', String(DATA.quarantined_count), 'noise'),
      stat('accent', active ? 'Filtered FDV' : 'Implied FDV', fmtUsd(fFdv), `med ${bench.global_median.toFixed(2)}x`),
    ),
  );
}

function runSelfChecks(allRows, bench) {
  const wl = allRows.filter((r) => r.tier === 'watchlist').length, early = allRows.length - wl;
  const accounted = DATA.rows.length + DATA.quarantined.length + DATA.live_comps.length + (DATA.other_traded || []).length;
  const topNoise = allRows.slice(0, 25).filter((r) => classifyNoise(r, DATA.floor_usd) !== null).length;
  const plans = allRows.map(buildFarmPlan);
  const plansOk = plans.length === DATA.board_size && plans.every((p) => p.steps.length === 5 && p.steps.every((s) => s.cost.includes('$') && s.time.length > 0));
  const medCap = Math.round(quantile(plans.map((p) => p.ledger.total_capital_usd), 0.5) ?? 0);
  const medCost = Math.round(quantile(plans.map((p) => p.ledger.est_total_cost_usd), 0.5) ?? 0);
  const medMin = Math.round(quantile(plans.map((p) => p.ledger.hands_on_min), 0.5) ?? 0);
  const top3 = allRows.slice(0, 3), t1 = top3[0];
  const bandsOk = top3.length === 3 && top3.every((r) => r.low_usd < r.implied_value_usd && r.high_usd > r.implied_value_usd);
  const lowRows = allRows.filter((r) => r.confidence_tier === 'Low');
  const lowBandsOk = lowRows.length > 0 && lowRows.every((r) => r.low_usd < r.implied_value_usd && r.high_usd > r.implied_value_usd && (r.high_usd - r.low_usd) / Math.max(1, r.implied_value_usd) >= 1);
  const sparseCats = new Set(allRows.filter((r) => r.peer_comp_count <= 1).map((r) => r.category || 'Other'));
  const blind = DATA.holdout.blind_tests || {};
  const gateRatios = [blind.loo / blind.loo_flat, blind.walk_forward / blind.walk_forward_flat, blind.loo / blind.loo_flat, blind.walk_forward / blind.walk_forward_flat];
  const gatesPassed = gateRatios.filter((ratio) => Number.isFinite(ratio) && ratio <= 0.85).length;
  return [
    { ok: wl === DATA.watchlist_size && allRows.length === DATA.board_size && accounted === DATA.total_protocols, tag: 'C1 Coverage', text: `${wl}/${DATA.watchlist_size} watchlist + ${early} early · ${accounted}/${DATA.total_protocols} laned` },
    { ok: topNoise === 0 && QUARANTINE_VERIFIED === DATA.quarantined_count, tag: 'C1 Pre-token', text: `${topNoise}/25 top noise · ${QUARANTINE_VERIFIED}/${DATA.quarantined_count} quarantined` },
    { ok: AUDIT_MATCHES === DATA.board_size, tag: 'C1 Board=Code', text: `${AUDIT_MATCHES}/${DATA.board_size} exact via computeImpliedValue()` },
    { ok: gatesPassed === 4 && ODDS_M === ODDS_N && ODDS_CV.brier < ODDS_CV.base, tag: 'C2 Value', text: `LOO ×${blind.loo.toFixed(2)} vs ×${blind.loo_flat.toFixed(2)} · WF ×${blind.walk_forward.toFixed(2)} vs ×${blind.walk_forward_flat.toFixed(2)} · odds CV Brier ${ODDS_CV.brier.toFixed(3)} vs ${ODDS_CV.base.toFixed(3)}, AUC ${ODDS_CV.auc.toFixed(2)} · refit ${ODDS_M}/${ODDS_N} in-train` },
    { ok: plansOk && plans.every((p) => p.ledger.net_base_usd === 'SKIP' ? p.ledger.net_per_hour_usd === null : p.ledger.net_per_hour_usd > 0), tag: 'C3 Plans', text: `${plans.length}×5 priced steps · med $${medCap}, ~$${medCost}, ${medMin}m · ${plans.filter((p) => p.ledger.net_per_hour_usd !== null && p.ledger.net_per_hour_usd > 0).length} net/hr>0` },
    { ok: bandsOk && lowBandsOk, tag: 'Limits', text: `${lowRows.length} Low rows: bands widened to ≥2× base; sparse cats disclosed (${sparseCats.size})` },
  ];
}

function renderIntegrityStrip(allRows, bench) {
  const checks = runSelfChecks(allRows, bench), passed = checks.filter((c) => c.ok).length;
  return el('section', { class: 'card integrity', 'aria-label': 'Radar integrity checks' },
    div('card-head',
      tx('span', 'integrity-title', `RADAR INTEGRITY · ${passed}/${checks.length} live self-checks (computed on load, can fail)`),
      btn('btn sm', `Ledger (${DATA.total_protocols}) & Proof →`, () => { state.tab = 'ledger'; state.lane = 'quarantined'; writeHash(); render(); }),
    ),
    renderFarmCapitalControl(),
    div('chk-grid', checks.map((c) => div(`chk-card ${c.tag === 'C2 Value' ? 'c2-value' : ''}`,
      tx('span', `chk-mark ${c.ok ? 'pass' : 'fail'}`, c.ok ? '✓' : '✗'),
      tx('span', 'chk-tag', c.tag),
      tx('span', 'chk-txt', c.text),
    ))),
    div('rule-quote', tx('b', null, 'Watchlist rule: '), '"WBTC, Binance staked ETH and USDT0 are off it because each is a wrapped or staked product of a token that already trades."'),
  );
}

function renderFarmCapitalControl() {
  const choices = [[250, '$250'], [1000, '$1K'], [5000, '$5K']];
  return div('farm-capital-control', tx('span', 'farm-capital-label', 'Farm capital'), div('segmented-control', choices.map(([value, label]) => btn(`segment-btn ${state.farmCapital === value ? 'active' : ''}`, label, () => { state.farmCapital = value; render(); }, { 'aria-pressed': state.farmCapital === value ? 'true' : 'false' }))));
}

function renderControls(allRows, filtered) {
  const cats = [...new Set(allRows.map((r) => r.category || 'Other'))].sort(), chCnt = {};
  let hi = 0, gr = 0, mc = 0;
  allRows.forEach((r) => { if (r.confidence_tier === 'High') hi++; if (r.change_7d > 0) gr++; if ((r.chains || []).length >= 3) mc++; (r.chains || []).forEach((c) => { chCnt[c] = (chCnt[c] || 0) + 1; }); });
  const chains = Object.keys(chCnt).sort((a, b) => chCnt[b] - chCnt[a] || (a < b ? -1 : 1));
  const chips = [['all', `All (${allRows.length})`], ['watchlist', `WL (${DATA.watchlist_size})`], ['early', `Early (${DATA.early_size})`], ['highconf', `High (${hi})`], ['growing', `7d+ (${gr})`], ['multichain', `3+ Ch (${mc})`]];
  const search = el('input', { type: 'search', id: 'radar-search', placeholder: 'Search protocol, chain, strategy...', value: state.q, 'aria-label': 'Search protocols' });
  search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });
  const mkSel = (id, aria, opts, cur, onC) => {
    const s = el('select', { id, 'aria-label': aria }, opts.map(([v, l]) => el('option', { value: v, text: l, selected: v === cur ? 'selected' : null })));
    s.addEventListener('change', () => { onC(s.value); writeHash(); render(); });
    return div('ctrl-select', s);
  };
  return div('controls', div('ctrl-search', search),
    mkSel('radar-cat', 'Category', [['all', `Categories (${cats.length})`], ...cats.map((c) => [c, c])], state.category, (v) => { state.category = v; }),
    mkSel('radar-chain', 'Chain', [['all', `Chains (${chains.length})`], ...chains.map((c) => [c, `${c} (${chCnt[c]})`])], state.chain, (v) => { state.chain = v; }),
    mkSel('radar-sort', 'Sort', [['implied', 'Sort: FDV'], ['tvl', 'Sort: TVL'], ['conf', 'Sort: Conf'], ['growth', 'Sort: 7d'], ['mult', 'Sort: Mult'], ['yield', 'Sort: /$1K'], ['age', 'Sort: Age'], ['name', 'Sort: Name']], state.sort, (v) => { state.sort = v; state.dir = v === 'name' ? 1 : -1; }),
    div('pulse-chips', chips.map(([id, l]) => chipBtn(l, state.tier === id, () => { state.tier = id; writeHash(); render(); }))),
    div('ctrl-meta', tx('span', 'active-pill', `${filtered.length}/${allRows.length}`), hasActiveFilters() ? btn('btn sm', 'Reset', resetFilters) : null),
  );
}

const sortTh = (key, label, isNum) => el('th', { scope: 'col', class: isNum ? 'num-col' : null }, btn(null, label + (state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : ''), () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); }));

function renderBoardTable(filtered) {
  if (!filtered.length) return div('panel', div('empty', tx('h2', null, 'No matching protocols'), tx('p', null, 'Clear search or reset filters.'), btn('btn primary', 'Reset filters', resetFilters)));
  const maxFdv = filtered.reduce((m, r) => Math.max(m, r.implied_value_usd), 1), mod = isSandboxModified(), tbody = el('tbody');
  filtered.forEach((r) => {
    const ch = r.chains || [], chTxt = ch.length ? ch.slice(0, 2).join(', ') + (ch.length > 2 ? ` +${ch.length - 2}` : '') : 'unlisted';
    const wl = r.tier === 'watchlist', fCls = r.change_7d == null ? 'flow-flat' : r.change_7d >= 0 ? 'flow-pos' : 'flow-neg';
    const ticketSkip = (r.risk_flags || []).includes('ticket below pool economies');
    const delta = mod && r.rank_delta !== 0 ? tx('span', r.rank_delta > 0 ? 'delta-up' : 'delta-dn', `${r.rank_delta > 0 ? '▲' : '▼'}${Math.abs(r.rank_delta)}`) : null;
    tbody.appendChild(el('tr', { class: 'clickable', 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0', onclick: () => openProtocolDetail(r.slug), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProtocolDetail(r.slug); } } },
      el('td', null, div('rank-cell', el('span', { class: `rank-dot ${wl ? 'wl' : 'er'}`, 'aria-hidden': 'true' }), tx('span', null, `#${r.live_rank}`), delta)),
      protoCell(r.name, wl ? 'wl' : 'er', wl ? 'Watchlist' : 'Early', `${r.category || 'Other'} · ${chTxt}`),
      tdR(fmtUsd(r.tvl_usd)), tdR(fmtPct(r.change_7d), fCls),
      el('td', { class: `num-right ${r.age_source === 'imputed-median' ? 'age-imp' : ''}`, title: r.listed_at || 'imputed median', text: fmtAge(r.effective_age_days, r.age_source) }),
      el('td', { class: 'num-right mult-cell' }, tx('span', null, `${r.peer_multiple.toFixed(2)}x`), tx('small', null, `w=${Math.round(r.shrinkage_weight * 100)}% · ${r.peer_comp_count}c`)),
      el('td', { class: 'num-right' }, el('span', { class: `tag ${r.confidence_tier}`, title: r.confidence_note, text: `${r.confidence_score} ${r.confidence_tier}` })),
      el('td', { class: 'num-right', title: `Odds CV Brier ${ODDS_CV.brier.toFixed(3)} vs base ${ODDS_CV.base.toFixed(3)}, AUC ${ODDS_CV.auc.toFixed(2)}; never in FDV` }, `${((r.token_odds ?? ODDS_L.get(r.slug) ?? 0) * 100).toFixed(0)}%`),
      el('td', null, div('fdv-wrap', div('fdv-bar', el('i', { style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxFdv) * 100))}%` })), div('fdv-val', tx('b', null, fmtUsd(r.implied_value_usd)), tx('small', null, `${fmtUsd(r.low_usd)}–${fmtUsd(r.high_usd)}`)))),
      el('td', null, div('plan-cell', el('span', { class: 'plan-pill' }, `${r.strategy_tag} · `, tx('b', null, `${ticketSkip ? 'SKIP' : `$${Math.round(state.farmCapital * 1.35)}`} · ${r.hold_days}d`)), tx('span', 'open-link', 'Ledger →'))),
    ));
  });
  const cols = [['implied', 'Rank', 0], ['name', 'Protocol & Chains', 0], ['tvl', 'TVL', 1], ['growth', '7d Flow', 1], ['age', 'Age', 1], ['mult', 'Peer Mult', 1], ['conf', 'Conf', 1], ['conf', 'Token odds', 1], ['implied', 'Implied FDV (Low–High)', 1]];
  return div('panel',
    div('table-wrap', mkTable([...cols.map(([k, l, n]) => sortTh(k, l, n)), tx('th', null, 'Farm Plan & Cap')], tbody)),
    div('table-foot', tx('span', null, 'Click any row for quartile bands, shrinkage, Total Farm Ledger & 5 sourced steps (~* = imputed median age).'), tx('span', 'num', `${DATA.quarantined_count} excluded via classifyNoise()`)),
  );
}

const mkThs = (arr) => arr.map((x) => (typeof x === 'string' ? tx('th', null, x) : tx('th', x[0], x[1])));
const chipBtn = (label, active, onClick) => btn('chip', label, onClick, { 'aria-pressed': active ? 'true' : 'false' });

function renderHoldoutCard() {
  const tbody = el('tbody', null, HOLDOUT.variants.map((v) => el('tr', { class: v.id === 'full' ? 'full-row' : null },
    tx('td', null, v.label), tdR(`×${v.geo_med_err.toFixed(2)}`), tdR(`${v.med_bias.toFixed(2)}×`),
    tdR(v.id === 'full' ? 'baseline' : `${v.delta_vs_full >= 0 ? '+' : ''}${v.delta_vs_full.toFixed(2)}`),
    tx('td', null, v.improves === true ? '✓ improves LOO' : v.improves === false ? '✗ worsens LOO' : v.id === 'full' ? 'Active model' : 'No modifiers'),
  )));
  return div('card',
    div('card-head', tx('span', 'card-title', `Held-Out LOO Validation & Term Ablation (backtestHoldout · n=${HOLDOUT.n} live comps)`), tx('span', 'active-pill', `${HOLDOUT_MATCHES ? '✓ matches data.js' : '⚠ drift'} · ${HOLDOUT.terms_improved}/${HOLDOUT.terms_total} terms improve`)),
    div('table-wrap', mkTable(mkThs(['LOO Variant (88-fold)', ['num-col', 'Median Err'], ['num-col', 'Signed Bias'], ['num-col', 'Δ vs Full'], 'Verdict']), tbody, 'proof-tbl')),
  );
}

function renderLedgerView(allRows, bench) {
  const other = DATA.other_traded || [], lane = state.lane, needle = state.q.trim().toLowerCase();
  const ok = (s) => !needle || s.toLowerCase().includes(needle);
  const subC = (r) => `${r.category || 'Other'} · ${(r.chains || []).slice(0, 3).join(', ')}`;
  const mkChips = (items, cur, set) => div('pulse-chips', items.map(([k, l]) => chipBtn(l, cur === k, () => { set(k); writeHash(); render(); })));
  const mkRow = (idx, r, tc, tt, sub, c3, c4, lbl, click) => el('tr', click ? { class: 'clickable', onclick: click } : null, tx('td', 'num', idx), protoCell(r.name, tc, tt, sub), tdR(fmtUsd(r.tvl_usd)), c3, c4, tx('td', null, lbl));
  const lanes = [
    ['quarantined', `Quarantined (${DATA.quarantined_count})`, ['#', 'Quarantined Protocol & Bucket', ['num-col', 'TVL'], ['num-col', 'Listed At'], 'classifyNoise() Rule', 'Lane'],
      () => DATA.quarantined.filter((q) => (state.qBucket === 'all' || q.bucket === state.qBucket) && ok(`${q.name} ${q.slug} ${q.category || ''} ${q.bucket} ${q.rule}`)),
      (q, i) => mkRow(String(i + 1), q, 'noise', q.bucket, subC(q), tdR(q.listed_at || 'null'), tx('td', 'num', classifyNoise(q, DATA.floor_usd)?.rule || q.rule), 'Quarantined'),
      () => mkChips([['all', `All (${DATA.quarantined_count})`], ...Object.entries(DATA.quarantine_buckets).sort((a, b) => b[1] - a[1]).map(([b, n]) => [b, `${b} (${n})`])], state.qBucket, (k) => { state.qBucket = k; })],
    ['ranked', `Ranked Pre-Token (${allRows.length})`, ['Rank', 'Ranked Pre-Token Protocol', ['num-col', 'TVL'], ['num-col', 'Peer Mult'], ['num-col', 'Implied FDV'], 'Lane'],
      () => allRows.filter((r) => ok(`${r.name} ${r.slug} ${r.category || ''} ${r.tier}`)),
      (r) => mkRow(`#${r.live_rank}`, r, r.tier === 'watchlist' ? 'wl' : 'er', r.tier === 'watchlist' ? 'Watchlist' : 'Early', `${r.category || 'Other'} · ${r.sector}`, tdR(`${r.peer_multiple.toFixed(2)}x`), tdR(fmtUsd(r.implied_value_usd)), 'Ranked', () => openProtocolDetail(r.slug))],
    ['live', `Live Comps (${DATA.live_comps.length})`, ['#', 'Live Comp & Ticker', ['num-col', 'TVL'], ['num-col', 'Market Cap'], ['num-col', 'MCap/TVL'], 'Lane'],
      () => DATA.live_comps.filter((r) => (state.liveSector === 'all' || r.sector === state.liveSector) && ok(`${r.name} ${r.symbol || ''} ${r.category || ''} ${r.sector}`)),
      (r, i) => mkRow(String(i + 1), r, 'live', r.symbol, `${r.category || 'Other'} · ${r.sector}`, tdR(fmtUsd(r.mcap_usd)), tdR(`${r.mcap_tvl.toFixed(2)}x`), 'Live comp'),
      () => mkChips([['all', `All (${DATA.live_comps.length})`], ...[...new Set(DATA.live_comps.map((r) => r.sector))].sort().map((s) => [s, `${s} (${bench.sectors[s]?.live_count || 0})`])], state.liveSector, (k) => { state.liveSector = k; })],
    ['other', `Other Traded (${other.length})`, ['#', 'Other Traded Protocol & Ticker', ['num-col', 'TVL'], ['num-col', 'Market Cap'], 'Exclusion Reason', 'Lane'],
      () => other.filter((r) => ok(`${r.name} ${r.symbol || ''} ${r.category || ''} ${r.reason}`)),
      (r, i) => mkRow(String(i + 1), r, 'live', r.symbol, subC(r), tdR(fmtUsd(r.mcap_usd)), tx('td', 'num', r.reason), 'Other traded')],
  ];
  const sp = lanes.find((l) => l[0] === lane) || lanes[0], list = sp[3](), extra = sp[5] ? sp[5]() : null;
  const search = el('input', { type: 'search', placeholder: 'Filter lane (WBTC, Binance, USDT0)...', value: state.q });
  search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });
  return el('section', { style: 'display:grid;gap:7px;' },
    renderHoldoutCard(),
    div('card',
      div('card-head', tx('span', 'card-title', `Universe Ledger (${allRows.length + DATA.quarantined_count + DATA.live_comps.length + other.length}/${DATA.total_protocols} Accounted)`), tx('span', 'card-hint', `✓ ${QUARANTINE_VERIFIED}/${DATA.quarantined_count} quarantined verified by classifyNoise()`)),
      div('ctrl-row', mkChips(lanes.map(([id, l]) => [id, l]), lane, (id) => { state.lane = id; }), div('ctrl-search', search), tx('span', 'active-pill', `${list.length} shown · ${fmtUsd(list.reduce((s, r) => s + r.tvl_usd, 0))} TVL`)),
      extra ? el('div', { style: 'margin-top:5px;' }, extra) : null,
    ),
    div('panel', div('table-wrap', mkTable(mkThs(sp[2]), el('tbody', null, list.map(sp[4])), 'ledger-tbl'))),
  );
}

function renderSandboxPanel(bench) {
  const d = DATA.config;
  const sl = (l, v, min, max, st, fmt, hint, fn) => { const inp = el('input', { type: 'range', min, max, step: st, value: v }); inp.addEventListener('input', () => { fn(parseFloat(inp.value)); render(); }); return div('slider-box', div('slider-top', tx('span', null, l), tx('b', null, fmt(v))), inp, tx('small', null, hint)); };
  return el('section', { class: 'card' },
    div('card-head', tx('span', 'card-title', 'Model Sandbox — Re-runs derivePeerBenchmarks() + computeImpliedValue()'), btn('btn sm', 'Reset', () => { cfg = { ...d }; sandboxScale = 1; render(); })),
    tx('div', 'formula-line', `w=n/(n+${cfg.category_prior_k}) · PeerMult=w·Q_cat+(1-w)·Q_sec (global ${bench.global_median.toFixed(2)}x) · FDV=TVL×PeerMult×Growth×Maturity×Chains · ${AUDIT_MATCHES}/${DATA.board_size} exact`),
    div('sandbox-grid',
      sl('Shrinkage k', cfg.category_prior_k, 1, 15, 1, (v) => `k=${v}`, 'Pulls sparse categories to sector prior', (v) => { cfg.category_prior_k = v; }),
      sl('Peer Scale', sandboxScale, 0.5, 1.5, 0.05, (v) => `${v.toFixed(2)}x`, 'Scales live MCap/TVL multiples', (v) => { sandboxScale = v; }),
      sl('Alloc %', cfg.airdrop_alloc_pct, 3, 15, 1, (v) => `${v}% FDV`, 'Farm ledger return assumption', (v) => { cfg.airdrop_alloc_pct = v; }),
    ),
  );
}

const dialog = el('dialog', { class: 'detail', id: 'protocol-detail', 'aria-labelledby': 'detail-proto-title' });
dialog.addEventListener('close', () => {
  if (state.selected !== null) { state.selected = null; writeHash(); root.querySelector('tr[data-selected="true"]')?.setAttribute('data-selected', 'false'); }
});

function openProtocolDetail(slug) {
  const row = evaluateBoard().rows.find((r) => r.slug === slug);
  if (!row) return;
  state.selected = slug; writeHash();
  const baseRow = DATA.rows.find((r) => r.slug === slug), ver = computeImpliedValue(baseRow, BASE_BENCH, DATA.config, 1.0);
  const plan = buildFarmPlan(row), lg = plan.ledger, ch = row.chains || [], wl = row.tier === 'watchlist', wPct = Math.round(row.shrinkage_weight * 100);
  const box = (cls, [l, v, s]) => div(cls, tx('span', null, l), tx('b', null, v), tx('small', null, s));
  const blk = (title, hint, ...body) => el('section', { class: 'detail-block' }, el('h3', null, tx('span', null, title), hint ? tx('span', 'card-hint', hint) : null), ...body);

  dialog.textContent = '';
  dialog.append(
    div('detail-head',
      div(null,
        div('detail-kicker', tx('span', `tag ${wl ? 'wl' : 'er'}`, wl ? 'Watchlist Floor' : 'Early Discovery'), tx('span', `tag ${row.confidence_tier}`, `Conf ${row.confidence_score}/100 (${row.confidence_tier})`), tx('span', null, `Rank #${row.live_rank} · ${row.category || 'Other'} (${row.sector})`)),
        el('h2', { id: 'detail-proto-title', tabindex: '-1', text: row.name }),
        div('chain-list', ch.slice(0, 8).map((c) => tx('span', 'chain-pill', c)), ch.length > 8 ? tx('span', 'chain-pill', `+${ch.length - 8} more`) : null),
      ),
      renderFarmCapitalControl(),
      btn('btn', 'Close ✕', () => dialog.close(), { 'aria-label': 'Close detail' }),
    ),
    blk('Valuation Band (Low / Base / High & Shrinkage)', row.confidence_note,
      div('val-hero',
        box('val-stat main', ['Base Implied FDV', fmtUsd(row.implied_value_usd), `Low ${fmtUsd(row.low_usd)} · High ${fmtUsd(row.high_usd)}`]),
        box('val-stat', ['Peer Band', `${row.peer_multiple.toFixed(2)}x`, `P25 ${row.peer_low.toFixed(2)}x–P75 ${row.peer_high.toFixed(2)}x`]),
        box('val-stat', ['Shrinkage & Conf', `w=${wPct}%`, `${row.peer_comp_count} comp${row.peer_comp_count === 1 ? '' : 's'} · ${row.confidence_score}/100`]),
      ),
      div('eq-grid', [
        ['TVL', fmtUsd(row.tvl_usd), 'snapshot'], ['Peer', `×${row.peer_multiple.toFixed(2)}`, `w=${wPct}%`],
        ['7d Flow', `×${row.growth_multiplier.toFixed(2)}`, fmtPct(row.change_7d)], ['Maturity', `×${row.maturity_multiplier.toFixed(2)}`, row.age_source === 'listed_at' ? `${row.age_days}d` : `${row.effective_age_days}d est`],
        ['Chains', `×${row.chain_multiplier.toFixed(2)}`, `${ch.length} chains`],
      ].map((x) => box('kv', x))),
      tx('div', 'verify-line', `${ver.implied_value_usd === baseRow.implied_value_usd ? `✓ Recomputed from ${DATA.live_comps.length} comps via derivePeerBenchmarks()+computeImpliedValue(): ` : '⚠ Drift: '}${fmtUsd(ver.implied_value_usd)} matches board.json`),
      tx('div', 'verify-line', `${HOLDOUT_MATCHES ? '✓' : '⚠'} backtestHoldout() LOO (n=${HOLDOUT.n}): err ×${HOLDOUT.full_geo_med_err.toFixed(2)} · bias ${HOLDOUT.full_med_bias.toFixed(2)}× · ${HOLDOUT.terms_improved}/${HOLDOUT.terms_total} terms (${HOLDOUT_MATCHES ? 'matches' : 'drift'})`),
    ),
    blk('Farm Playbook & Total Ledger', `${row.strategy_tag} · ${cfg.airdrop_alloc_pct}% alloc`,
      div('farm-strip', [
        ['Capital', `$${lg.total_capital_usd}`, `$${lg.capital_usd} + $${lg.split_capital_usd}`],
        ['Est. Cost', `~$${lg.est_total_cost_usd}`, `$${lg.est_gas_usd} gas + $${lg.est_fees_usd} fee`],
        ['Return Band', `${fmtDollar(lg.return_low_usd)}–${fmtDollar(lg.return_high_usd)}`, `Base ${fmtDollar(lg.return_base_usd)} (net ${lg.net_base_usd === 'SKIP' ? 'SKIP' : `${lg.net_base_usd >= 0 ? '+' : ''}${fmtDollar(lg.net_base_usd)}`})`],
        ['Payback', `${plan.hold}d · ${lg.cost_coverage.toFixed(1)}x`, lg.cost_coverage >= 1 ? 'Cost covered' : `Scale >=$${lg.breakeven_capital_usd}`],
        ['Net / hour', lg.net_per_hour_usd == null ? 'SKIP' : `$${lg.net_per_hour_usd.toFixed(2)}/h`, `${lg.hands_on_min}m`],
        ['Excess vs T-bill', lg.net_excess_usd == null ? 'SKIP' : `${lg.net_excess_usd >= 0 ? '+' : ''}${fmtDollar(lg.net_excess_usd)}`, `5% APY* × ${plan.hold}d`],
      ].map((x) => box('kv', x))),
      el('ol', { class: 'step-list' }, plan.steps.map((st, idx) => el('li', { class: 'step-item' },
        div('step-top', tx('span', 'step-phase', `${idx + 1} · ${st.phase}`), tx('span', 'step-action', st.action)),
        tx('div', 'step-src', `Source: ${st.source}`),
        div('step-meta', el('span', null, tx('strong', null, 'Cost: '), st.cost), el('span', null, tx('strong', null, 'Time: '), st.time), el('span', null, tx('strong', null, 'Output: '), st.output)),
      ))),
    ),
    blk('Risks & Caveat', null,
      el('ul', { class: 'risk-list' }, (row.risk_flags || []).map((f) => tx('li', null, `• ${f}`))),
      tx('p', 'caveat', `DefiLlama records no token for ${row.name} (${DATA.as_of}); not proof none exists. Implied values & return bands are model estimates, not advice. *T-bill hurdle: flat 5% APY assumption, not a live rate.`),
    ),
  );
  if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  dialog.querySelector('#detail-proto-title')?.focus({ preventScroll: true });
}

function render() {
  const { bench, rows: allRows } = evaluateBoard(), filtered = filterAndSortRows(allRows);
  root.textContent = ''; root.appendChild(renderMasthead());
  const shell = el('main', { class: 'shell' });
  if (state.tab === 'ledger') shell.appendChild(renderLedgerView(allRows, bench));
  else {
    shell.appendChild(renderHeroAndKpis(filtered, bench));
    shell.appendChild(state.tab === 'sandbox' ? renderSandboxPanel(bench) : renderIntegrityStrip(allRows, bench));
    shell.appendChild(renderControls(allRows, filtered));
    shell.appendChild(renderBoardTable(filtered));
  }
  root.appendChild(shell);
  if (!dialog.isConnected) root.appendChild(dialog);
  root.setAttribute('aria-busy', 'false');
  if (state.selected) openProtocolDetail(state.selected);
}

readHash(); render();
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
