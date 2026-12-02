// Token Radar — Static Interactive Dashboard (zero network, zero frameworks).
// Independently executes classifyNoise(), derivePeerBenchmarks(), assessConfidence(),
// computeImpliedValue(), gasProfileFor(), and buildFarmPlan() in-browser from window.RADAR,
// verifying exact agreement with sealed board.json (consistent with lib/model.ts).
(() => {
'use strict';
const DATA = window.RADAR;
if (!DATA) return;

const root = document.getElementById('radar-root');
let cfg = { ...DATA.config }, sandboxScale = 1.0;
const state = { tab: 'board', q: '', category: 'all', sector: 'all', chain: 'all', tier: 'all', qBucket: 'all', liveSector: 'all', sort: 'implied', dir: -1, selected: null, pinned: [] };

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

// --- Noise Quarantine (explicit rules keeping wrapped/bridge/staked/CEX off the main board) ---
const NOISE_PATTERNS = {
  CEX_CATEGORIES: new Set(['CEX']),
  BRIDGE_CATEGORIES: new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge']),
  WRAPPED_STAKED_CATEGORIES: new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'Staking Pool']),
  EXCHANGE_PREFIX: /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini|Robinhood|HTX|KuCoin|Deribit|Bitstamp|Crypto-com|Poloniex|BingX|Indodax|HashKey|OSL)\b/i,
  WRAPPED_STAKED_NAME: /\b(wrapped|staked|staking|restaking|wbtc|cbeth|steth|usdt0|usdcx)\b/i,
  VERSIONED_NAME: /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,
};

function classifyNoise(proto, floorUsd) {
  const cat = proto.category || '';
  if (NOISE_PATTERNS.CEX_CATEGORIES.has(cat)) return { bucket: 'CEX & Custodial', rule: 'category:CEX' };
  if (NOISE_PATTERNS.EXCHANGE_PREFIX.test(proto.name)) return { bucket: 'CEX & Custodial', rule: 'exchange-prefix' };
  if (NOISE_PATTERNS.BRIDGE_CATEGORIES.has(cat)) return { bucket: 'Bridge & Wrapper', rule: `category:${cat}` };
  if (NOISE_PATTERNS.WRAPPED_STAKED_CATEGORIES.has(cat)) return { bucket: 'Wrapped & Staked', rule: `category:${cat}` };
  if (NOISE_PATTERNS.WRAPPED_STAKED_NAME.test(proto.name)) return { bucket: 'Wrapped & Staked', rule: 'wrapped/staked-name' };
  if (NOISE_PATTERNS.VERSIONED_NAME.test(proto.name)) return { bucket: 'Versioned Pool', rule: 'versioned-suffix' };
  if (proto.tvl_usd >= floorUsd) return { bucket: 'Parent Sub-Product', rule: 'above-floor parentProtocol' };
  return null;
}

function sectorOf(category) {
  const c = (category || '').toLowerCase();
  if (/dex|derivative|perpetual|option|prediction|liquidity|otc|launchpad/.test(c)) return 'Trading & Markets';
  if (/lend|cdp|collateral|stable|insurance/.test(c)) return 'Credit & Stablecoins';
  if (/yield|curator|allocator|farm|basis|index|restak|staking/.test(c)) return 'Yield & Curation';
  return 'RWA & Infrastructure';
}

// --- Independent Empirical Bayes Derivation (two-stage shrinkage with quartile bands & confidence) ---
function derivePeerBenchmarks(liveComps, pretokenRows, ac) {
  const allR = liveComps.map((p) => clamp(p.mcap_usd / p.tvl_usd, ac.ratio_floor, ac.ratio_cap));
  const g25 = round4(quantile(allR, 0.25) ?? 0.1), g50 = round4(quantile(allR, 0.5) ?? 0.24), g75 = round4(quantile(allR, 0.75) ?? 0.55);
  const bySec = {}, byCat = {};
  liveComps.forEach((p) => {
    const r = clamp(p.mcap_usd / p.tvl_usd, ac.ratio_floor, ac.ratio_cap);
    (bySec[sectorOf(p.category)] ||= []).push(r);
    (byCat[p.category || 'Other'] ||= []).push(r);
  });
  const sectors = {};
  Object.keys(bySec).sort().forEach((sec) => {
    const arr = bySec[sec], w = round4(arr.length / (arr.length + ac.sector_prior_k));
    const r25 = quantile(arr, 0.25) ?? g25, r50 = quantile(arr, 0.5) ?? g50, r75 = quantile(arr, 0.75) ?? g75;
    sectors[sec] = { sector: sec, live_count: arr.length, shrinkage_weight: w, shrunk_p25: round4(w * r25 + (1 - w) * g25), shrunk_median: round4(w * r50 + (1 - w) * g50), shrunk_p75: round4(w * r75 + (1 - w) * g75) };
  });
  const categories = {};
  [...new Set([...pretokenRows.map((p) => p.category || 'Other'), ...Object.keys(byCat)])].sort().forEach((cat) => {
    const sec = sectorOf(cat), sb = sectors[sec];
    const s25 = sb ? sb.shrunk_p25 : g25, s50 = sb ? sb.shrunk_median : g50, s75 = sb ? sb.shrunk_p75 : g75;
    const arr = byCat[cat] || [], n = arr.length, w = round4(n / (n + ac.category_prior_k));
    const r25 = n > 0 ? quantile(arr, 0.25) : null, r50 = n > 0 ? quantile(arr, 0.5) : null, r75 = n > 0 ? quantile(arr, 0.75) : null;
    const base = round4(r50 === null ? s50 : w * r50 + (1 - w) * s50);
    const eLo = n >= 3 && r25 !== null ? w * r25 + (1 - w) * s25 : s25, eHi = n >= 3 && r75 !== null ? w * r75 + (1 - w) * s75 : s75;
    const unc = 0.22 * (1 - w);
    const sLo = 0.55 * eLo + 0.45 * (base * (0.58 - unc * 0.65)), sHi = 0.55 * eHi + 0.45 * (base * (1.48 + unc * 1.35));
    categories[cat] = {
      category: cat, sector: sec, live_count: n, shrinkage_weight: w, sector_prior: round4(s50),
      peer_low: round4(clamp(Math.min(sLo, base * (0.82 - unc * 0.3)), Math.max(ac.ratio_floor * 0.75, base * 0.42), base)),
      peer_multiple: base,
      peer_high: round4(clamp(Math.max(sHi, base * (1.2 + unc * 0.5)), base, Math.min(ac.ratio_cap * 1.15, base * 1.95))),
    };
  });
  const ages = pretokenRows.map((p) => ageDaysFrom(DATA.as_of, p.listed_at)).filter((d) => d !== null);
  return { global_p25: g25, global_median: g50, global_p75: g75, live_comp_count: liveComps.length, median_pretoken_age_days: Math.round(quantile(ages, 0.5) ?? ac.unknown_age_days), sectors, categories };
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
  const factor = growthMult * maturityMult * chainMult;
  const implied = Math.max(1, Math.round(row.tvl_usd * pBase * factor));
  const lowUsd = Math.max(1, Math.min(implied, Math.round(row.tvl_usd * pLo * factor * (ageSource === 'imputed-median' ? 0.92 : 1))));
  const highUsd = Math.max(implied, Math.round(row.tvl_usd * pHi * factor * (ageSource === 'imputed-median' ? 1.08 : 1)));
  const estPool = Math.max(1, Math.round(implied * (ac.airdrop_alloc_pct / 100)));
  return {
    sector: b ? b.sector : sectorOf(row.category), peer_low: pLo, peer_multiple: pBase, peer_high: pHi, peer_comp_count: n, shrinkage_weight: w,
    growth_multiplier: growthMult, maturity_multiplier: maturityMult, chain_multiplier: chainMult,
    age_days: obsAge, effective_age_days: effAge, age_source: ageSource, implied_value_usd: implied, low_usd: lowUsd, high_usd: highUsd,
    ...assessConfidence(row, obsAge !== null, w, pLo, pBase, pHi, n), est_airdrop_pool_usd: estPool, est_yield_per_1k_usd: Math.max(1, Math.round((estPool / Math.max(1, row.tvl_usd)) * 1000)),
  };
}

const BASE_BENCH = derivePeerBenchmarks(DATA.live_comps, DATA.rows, DATA.config);
const AUDIT_MATCHES = DATA.rows.filter((r) => computeImpliedValue(r, BASE_BENCH, DATA.config, 1.0).implied_value_usd === r.implied_value_usd).length;
const QUARANTINE_VERIFIED = DATA.quarantined.filter((q) => classifyNoise(q, DATA.floor_usd)?.bucket === q.bucket).length;

const isSandboxModified = () => {
  const d = DATA.config;
  return sandboxScale !== 1 || cfg.category_prior_k !== d.category_prior_k || cfg.growth_weight !== d.growth_weight || cfg.maturity_range !== d.maturity_range || cfg.chain_weight !== d.chain_weight || cfg.airdrop_alloc_pct !== d.airdrop_alloc_pct;
};
function evaluateBoard() {
  const mod = isSandboxModified(), bench = mod ? derivePeerBenchmarks(DATA.live_comps, DATA.rows, cfg) : BASE_BENCH;
  const rows = DATA.rows.map((r) => ({ ...r, ...computeImpliedValue(r, bench, cfg, sandboxScale), live_rank: r.rank, rank_delta: 0 }));
  if (mod) { rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1)); rows.forEach((r, i) => { r.live_rank = i + 1; r.rank_delta = r.rank - r.live_rank; }); }
  return { bench, rows };
}

// --- Gas Profile & Auditable 5-Step Farm Playbook + Total Ledger ---
function gasProfileFor(chain) {
  const c = (chain || '').toLowerCase();
  if (c === 'ethereum') return { label: 'Ethereum L1', setupGas: 12, weeklyGas: 4, note: 'fund a dedicated EVM wallet off-peak (~5-15 gwei)' };
  if (/solana|sui|stellar|algorand|tron|aptos|ton|ripple|noble|bittensor/.test(c)) return { label: `${chain} fast L1`, setupGas: 1, weeklyGas: 0.25, note: `fund a ${chain} wallet with native gas (<$1 covers dozens of txs)` };
  if (/base|arbitrum|optimism|polygon|ink|monad|unichain|scroll|linea|avalanche|binance|flare|plume|plasma|berachain|katana|corn|arc|pharos|hyperliquid|morph|bsquared/.test(c)) return { label: `${chain} L2/EVM`, setupGas: 2, weeklyGas: 0.5, note: `bridge USDC/ETH to ${chain} via official bridge into a dedicated wallet` };
  return { label: chain, setupGas: 4, weeklyGas: 1, note: `fund a ${chain} wallet with native gas reserve for approvals & unwinds` };
}

// Strategy templates: [regex, feeRate, deployTpl, phase3, multiTpl, singleTpl, cadenceTpl, cadOutTpl]
const PLAYBOOK_SPECS = [
  [/curator/, 0, 'Deposit ${cap} USDC into {n} top curated vault on {p}; check fee & cap.', 'Diversify', 'Put ${split} in a 2nd {n} vault on {s} across chains.', 'Split ${split} into a 2nd {n} vault on {p} for tier weight.', 'Check APY & rebalance every 14d over {w}w.', '{bw} biweekly epochs'],
  [/allocator/, 0, 'Deposit ${cap} USDC/ETH into {n} flagship vault on {p}; hold receipt token.', 'Compose', 'Deploy ${split} on {s} via {n} & pair receipt in lending/LP.', 'Use {n} receipt in a {p} integration (or add ${split} tier 2).', 'Check weekly accruals for {hold}d & withdrawal cooldowns.', '{w} weekly epochs'],
  [/lend|cdp|collateral/, 0.004, 'Supply ${cap} USDC/ETH collateral to {n} main market on {p}.', 'Borrow', 'Borrow 35% LTV (${split}) stables on {n} ({p}, HF>2.0).', 'Borrow 35% LTV (${split}) stables on {n} ({p}, HF>2.0).', 'Check HF weekly; repay/re-borrow every 10-14d over {hold}d.', '{w} borrower epochs'],
  [/dex|liquidity|farm|leveraged/, 0.005, 'LP ${cap} in {n} deepest stable/major pair on {p} (wide range).', 'Volume', 'Run 3-4 swaps (${swap} ea) on {n} across {p} & {s}.', 'Run 3-4 swaps (${swap} ea) across {n} pools on {p}.', 'Harvest fees, re-center, and log 1 swap/wk over {hold}d.', '{w} LP + swap weeks'],
  [/rwa|stable|cedefi/, 0, 'Check {n} eligibility; mint/buy ${cap} of its yield asset on {p}.', 'Utilize', 'Hold {n} on {p} & stake/LP ${split} on {s} for snapshots.', 'Stake ${split} of {n} yield asset in its native pool on {p}.', 'Hold {hold}d across yield epochs; check redemption weekly.', '{hold}d holder history'],
  [/basis|yield|index/, 0, 'Deposit ${cap} USDC into {n} delta-neutral basis/yield vault on {p}.', 'Optimize', 'Put ${split} in a locked/PT-YT tranche on {n} ({p}/{s}).', 'Put ${split} in a locked/PT-YT tranche on {n} ({p}).', 'Check funding/yield weekly; roll tranches over {hold}d.', '{w} yield epochs'],
  [/derivative|perpetual|prediction|otc/, 0.02, 'Deposit ${cap} USDC margin on {n} ({p}); check fee & liq buffer.', 'Trade', 'Run 1-2x hedged orders totaling 4-6x margin vol on {n}.', 'Run 1-2x hedged orders totaling 4-6x margin vol on {n}.', 'Keep active OI with 1-2 trades/wk over {hold}d.', '{w} trader epochs + OI'],
  [/.*/, 0, 'Deposit/stake ${cap} USDC/native into {n} core contract on {p}.', 'Engage', 'Run a 2nd ${split} tx on {n} via {s} for multi-chain proof.', 'Run a 2nd action (delegate/compound/route) on {n} ({p}).', 'Log 1 tx every 7-14d across {hold}d of snapshots.', '{w} snapshot weeks'],
];
const fillTpl = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k]);

function buildFarmPlan(row) {
  const ch = row.chains || [], p = ch[0] || 'primary chain', s = ch[1] || null;
  const gas = gasProfileFor(p), sGasP = s ? gasProfileFor(s) : gas;
  const cap = row.capital_usd, split = row.split_capital_usd, totalCap = cap + split, hold = row.hold_days, w = Math.max(4, Math.round(hold / 7));
  const secGas = Math.max(1, Math.round(sGasP.setupGas * (s ? 0.85 : 0.6))), cadGas = Math.max(1, Math.round(gas.weeklyGas * w));
  const estGas = Math.max(1, Math.round(gas.setupGas + secGas + cadGas));
  const sp = PLAYBOOK_SPECS.find(([re]) => re.test((row.category || '').toLowerCase()));
  const feeRate = sp[1], fees = feeRate > 0 ? Math.max(feeRate >= 0.02 ? 2 : 1, Math.round(cap * feeRate)) : 0, totalCost = estGas + fees;

  const alloc = cfg.airdrop_alloc_pct / 100, share = totalCap / Math.max(1, row.tvl_usd);
  const retLow = round2(share * row.low_usd * alloc), retBase = round2(share * row.implied_value_usd * alloc), retHigh = round2(share * row.high_usd * alloc);
  const netBase = round2(retBase - totalCost), cov = round2(retBase / Math.max(1, totalCost));
  const breakCap = Math.max(totalCap, Math.ceil((totalCost * 1.25) / Math.max(0.0005, retBase / Math.max(1, totalCap)) / 25) * 25);
  const payback = cov >= 1 ? `TGE (${hold}d · ${cov.toFixed(1)}x cov.)` : `TGE (${hold}d · >=$${breakCap} for 1.25x)`;

  const tvl = fmtUsd(row.tvl_usd), cat = row.category || 'Other', n = row.name;
  const ageSrc = row.age_source === 'listed_at' ? `listed_at=${row.listed_at} (${row.age_days}d)` : `listed_at=null (est ${row.effective_age_days}d)`;
  const vars = { n, p, s: s || p, cap, split, swap: Math.round(cap * 0.4), hold, w, bw: Math.max(2, Math.round(w / 2)) };
  const coreRet = round2(retBase * (cap / totalCap)), splitRet = round2(retBase * (split / totalCap));
  const mk = (phase, action, source, cost, time, output) => ({ phase, action, source, cost, time, output });

  return {
    ledger: { capital_usd: cap, split_capital_usd: split, total_capital_usd: totalCap, est_gas_usd: estGas, est_fees_usd: fees, est_total_cost_usd: totalCost, return_low_usd: retLow, return_base_usd: retBase, return_high_usd: retHigh, net_base_usd: netBase, cost_coverage: cov, breakeven_capital_usd: breakCap, payback_summary: payback },
    hold,
    steps: [
      mk('Prep', `On ${p}, ${gas.note}; isolate ${n} approvals & keep seed offline.`, `chains[0]=${p} (${gas.label})`, `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} buffer`, '5m prep', 'Isolated wallet funded; 0 cross-approval risk'),
      mk('Deploy', fillTpl(sp[2], vars), `tvl=${tvl}, cat=${cat}, chains[0]=${p}`, `$${cap} + ~$${gas.setupGas} gas`, '15m setup', `Core TVL share (~${fmtDollar(coreRet)} base)`),
      mk(sp[3], fillTpl(s ? sp[4] : sp[5], vars), s ? `chains=${ch.length} (chains[1]=${s})` : `chains=1 (${p}), cat=${cat}`, feeRate > 0 ? `~$${fees} fees + ~$${secGas} gas` : `$${split} + ~$${secGas} gas`, feeRate >= 0.02 ? '20m wk 1' : '10m setup', `${sp[3]} tier (+${fmtDollar(splitRet)} base)`),
      mk('Cadence', fillTpl(sp[6], vars), `${ageSrc}, 7d=${fmtPct(row.change_7d)} -> ${hold}d`, `~$${cadGas} gas/${w}w`, `10m/wk (${hold}d)`, fillTpl(sp[7], vars)),
      mk('Verify', row.change_7d != null && row.change_7d <= -10 ? `7d TVL ${row.change_7d.toFixed(1)}%: check exit liquidity before unwind; verify ${n} points & archive txs.` : `After day ${hold}, check ${n} official points tracker before unwind & archive tx hashes.`, `fdv=${fmtUsd(row.low_usd)}-${fmtUsd(row.high_usd)}, tvl=${tvl}, ${cfg.airdrop_alloc_pct}%`, '$0 (unwind gas)', '10m exit', `Ledger: ${fmtDollar(retLow)}-${fmtDollar(retHigh)} vs ~$${totalCost} cost`),
    ],
  };
}

// --- DOM helpers ---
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
const btn = (c, text, onclick, extra) => el('button', { type: 'button', class: c, text, onclick, ...extra });
const mkTable = (ths, tbody, cls) => el('table', cls ? { class: cls } : null, el('thead', null, el('tr', null, ths)), tbody);

// --- Hash state, filters, compare & CSV export ---
const HMAP = [['tab', 'tab'], ['q', 'q'], ['cat', 'category'], ['sector', 'sector'], ['chain', 'chain'], ['tier', 'tier'], ['qb', 'qBucket'], ['sort', 'sort'], ['p', 'selected']];
const HDEF = { tab: 'board', q: '', category: 'all', sector: 'all', chain: 'all', tier: 'all', qBucket: 'all', sort: 'implied', selected: null };
function readHash() { const p = new URLSearchParams(window.location.hash.replace(/^#/, '')); HMAP.forEach(([k, s]) => { if (p.get(k)) state[s] = p.get(k); }); if (p.get('dir')) state.dir = p.get('dir') === 'asc' ? 1 : -1; }
function writeHash() { const p = new URLSearchParams(); HMAP.forEach(([k, s]) => { if (state[s] && state[s] !== HDEF[s]) p.set(k, state[s]); }); if (state.dir !== -1) p.set('dir', 'asc'); const s = p.toString(); window.history.replaceState(null, '', s ? `#${s}` : location.pathname + location.search); }
const hasActiveFilters = () => state.q.trim() !== '' || state.category !== 'all' || state.sector !== 'all' || state.chain !== 'all' || state.tier !== 'all';
const resetFilters = () => { Object.assign(state, { q: '', category: 'all', sector: 'all', chain: 'all', tier: 'all' }); writeHash(); render(); };
function togglePin(slug, ev) { if (ev) ev.stopPropagation(); const i = state.pinned.indexOf(slug); if (i >= 0) state.pinned.splice(i, 1); else { if (state.pinned.length >= 3) state.pinned.shift(); state.pinned.push(slug); } render(); }
function exportFilteredCsv(rows) {
  const cols = ['rank', 'slug', 'name', 'tier', 'category', 'sector', 'tvl_usd', 'change_7d', 'age_days', 'age_source', 'peer_multiple', 'shrinkage_weight', 'low_usd', 'implied_value_usd', 'high_usd', 'confidence_score', 'confidence_tier', 'strategy_tag'];
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), a = el('a', { href: url, download: `token-radar-${DATA.as_of}.csv` });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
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

// --- UI Sections ---
function renderMasthead() {
  const tab = (id, l) => btn(null, l, () => { state.tab = id; writeHash(); render(); }, { 'aria-pressed': state.tab === id ? 'true' : 'false' });
  return el('header', { class: 'masthead' }, div('masthead-inner',
    div('brand', el('span', { class: 'brand-logo', 'aria-hidden': 'true' }), tx('span', 'brand-title', 'Token Radar'), tx('span', 'brand-badge', `${DATA.model_version} · Live EB Engine`)),
    div('mast-right',
      tx('span', 'mast-meta', `Snapshot ${DATA.as_of} · ${DATA.total_protocols} scanned · ${AUDIT_MATCHES}/${DATA.board_size} verified`),
      el('nav', { class: 'view-tabs', 'aria-label': 'Dashboard views' }, tab('board', `Pre-Token (${DATA.board_size})`), tab('quarantine', `Quarantined (${DATA.quarantined_count})`), tab('live', `Live Comps (${DATA.live_comps.length})`), tab('sandbox', 'Model Sandbox')),
    ),
  ));
}

function renderHeroAndKpis(filtered, bench) {
  const fFdv = filtered.reduce((s, r) => s + r.implied_value_usd, 0), fTvl = filtered.reduce((s, r) => s + r.tvl_usd, 0);
  const active = hasActiveFilters(), fM = Math.round(DATA.floor_usd / 1e6);
  const kpi = (c, l, v, s) => div(`kpi ${c}`, tx('span', 'kpi-label', l), tx('b', 'kpi-value', v), tx('span', 'kpi-sub', s));
  return el('section', { class: 'hero-row' },
    div('hero-copy',
      tx('span', 'hero-kicker', `Pre-Token Radar · $${fM}M Floor + Early Discovery + Noise Quarantine`),
      tx('h1', null, 'Pre-token protocols ranked by peer-quartile FDV'),
      tx('p', null, `Covers ${DATA.watchlist_size}/${DATA.watchlist_size} watchlist + ${DATA.early_size} clean early finds; quarantines ${DATA.quarantined_count} wrapped/bridge/staked/CEX rows. Bands derive live from ${bench.live_comp_count} DeFi comps. DefiLlama records no token (not proof none exists); values are model estimates.`),
    ),
    div('kpi-grid',
      kpi('accent', 'Watchlist Floor', `${DATA.watchlist_size} / ${DATA.watchlist_size}`, `100% of >=$${fM}M`),
      kpi('amber', active ? 'Filtered Scope' : 'Clean Pre-Token', active ? `${filtered.length} / ${DATA.board_size}` : String(DATA.board_size), active ? `${fmtUsd(fTvl)} TVL` : `${DATA.early_size} early · ${DATA.live_total} live`),
      kpi('rose', 'Quarantined', String(DATA.quarantined_count), 'Wrapped, bridge, staked, CEX'),
      kpi('accent', active ? 'Filtered FDV' : 'Total Implied FDV', fmtUsd(fFdv), `Med ${bench.global_median.toFixed(2)}x [${bench.global_p25.toFixed(2)}-${bench.global_p75.toFixed(2)}]`),
    ),
  );
}

function renderSignalStrip(allRows, bench) {
  const totals = {};
  allRows.forEach((r) => { totals[r.sector] = (totals[r.sector] || 0) + r.implied_value_usd; });
  const secs = Object.keys(totals).sort((a, b) => totals[b] - totals[a]), maxFdv = secs.length ? totals[secs[0]] : 1;
  const growing = allRows.filter((r) => r.change_7d != null && r.change_7d > 0).length;
  const highC = allRows.filter((r) => r.confidence_tier === 'High').length;
  const multi = allRows.filter((r) => (r.chains || []).length >= 3).length;
  const chips = [['all', `All (${allRows.length})`], ['watchlist', `Watchlist (${DATA.watchlist_size})`], ['early', `Early (${DATA.early_size})`], ['highconf', `High Conf (${highC})`], ['growing', `7d+ (${growing})`], ['multichain', `3+ Chains (${multi})`]];
  return el('section', { class: 'signal-grid' },
    div('card',
      div('card-head', tx('span', 'card-title', 'Implied FDV by DeFi Sector (click to filter)'), tx('span', 'card-hint', 'Shrunk P50 (live comps n)')),
      div('sector-bars', secs.map((sec) => {
        const b = bench.sectors[sec], mult = b ? `${b.shrunk_median.toFixed(2)}x (n=${b.live_count})` : `${bench.global_median.toFixed(2)}x`;
        const tog = () => { state.sector = state.sector === sec ? 'all' : sec; writeHash(); render(); };
        return el('div', { class: 'sector-row', 'data-active': state.sector === sec ? 'true' : 'false', role: 'button', tabindex: '0', onclick: tog, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } } },
          tx('span', 'sector-name', sec), div('sector-track', el('div', { class: 'sector-fill', style: `width:${Math.max(4, Math.round((totals[sec] / maxFdv) * 100))}%` })),
          el('span', { class: 'sector-stat' }, `${fmtUsd(totals[sec])} `, tx('em', null, `· ${mult}`)),
        );
      })),
    ),
    div('card',
      div('card-head', tx('span', 'card-title', 'Segments & Quarantine Guard'), btn('card-link', `${DATA.quarantined_count} noise quarantined →`, () => { state.tab = 'quarantine'; writeHash(); render(); })),
      div('pulse-chips', chips.map(([id, l]) => chipBtn(l, state.tier === id, () => { state.tier = id; writeHash(); render(); }))),
      div('pulse-metrics',
        div('pulse-box', tx('span', null, 'In-Browser Audit'), tx('b', null, `${AUDIT_MATCHES}/${DATA.board_size} exact`)),
        div('pulse-box', tx('span', null, 'Confidence Mix'), tx('b', null, `${highC}H · ${allRows.filter((r) => r.confidence_tier === 'Med').length}M`)),
        div('pulse-box', tx('span', null, 'Age Median'), tx('b', null, `${fmtAge(bench.median_pretoken_age_days, 'listed_at')} (${allRows.filter((r) => r.age_source === 'imputed-median').length} est)`)),
      ),
    ),
  );
}

function renderControls(allRows, filtered) {
  const cats = [...new Set(allRows.map((r) => r.category || 'Other'))].sort(), chCnt = {};
  allRows.forEach((r) => (r.chains || []).forEach((c) => { chCnt[c] = (chCnt[c] || 0) + 1; }));
  const chains = Object.keys(chCnt).sort((a, b) => chCnt[b] - chCnt[a] || (a < b ? -1 : 1));
  const search = el('input', { type: 'search', id: 'radar-search', placeholder: 'Search protocol, category, chain, or strategy (/)...', value: state.q, 'aria-label': 'Search protocols' });
  search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });
  const mkSel = (id, aria, opts, cur, onC) => {
    const s = el('select', { id, 'aria-label': aria }, opts.map(([v, l]) => el('option', { value: v, text: l, selected: v === cur ? 'selected' : null })));
    s.addEventListener('change', () => { onC(s.value); writeHash(); render(); });
    return div('ctrl-select', s);
  };
  return div('controls', div('ctrl-search', search),
    mkSel('radar-cat', 'Category', [['all', `All categories (${cats.length})`], ...cats.map((c) => [c, c])], state.category, (v) => { state.category = v; }),
    mkSel('radar-chain', 'Chain', [['all', `All chains (${chains.length})`], ...chains.map((c) => [c, `${c} (${chCnt[c]})`])], state.chain, (v) => { state.chain = v; }),
    mkSel('radar-sort', 'Sort', [['implied', 'Sort: Implied FDV'], ['tvl', 'Sort: TVL'], ['conf', 'Sort: Confidence'], ['growth', 'Sort: 7d Flow'], ['mult', 'Sort: Peer Mult'], ['yield', 'Sort: Est. / $1K'], ['age', 'Sort: Age'], ['name', 'Sort: Name']], state.sort, (v) => { state.sort = v; state.dir = v === 'name' ? 1 : -1; }),
    div('ctrl-meta', tx('span', 'active-pill', `${filtered.length} of ${allRows.length} shown`), hasActiveFilters() ? btn('btn', 'Reset', resetFilters) : null, btn('btn', 'Export CSV', () => exportFilteredCsv(filtered))),
  );
}

function renderCompareBar(allRows) {
  if (!state.pinned.length) return null;
  const pinned = state.pinned.map((s) => allRows.find((r) => r.slug === s)).filter(Boolean);
  return div('compare-bar',
    div('compare-pills', tx('strong', null, `Compare (${pinned.length}/3):`), pinned.map((r) => tx('span', 'compare-pill', `${r.name} (${fmtUsd(r.implied_value_usd)})`))),
    div('compare-pills', btn('btn primary', 'Open Side-by-Side', () => openCompareModal(pinned)), btn('btn', 'Clear', () => { state.pinned = []; render(); })),
  );
}

const sortTh = (key, label, isNum) => el('th', { scope: 'col', class: isNum ? 'num-col' : null }, btn(null, label + (state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : ''), () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); }));

function renderBoardTable(filtered) {
  if (!filtered.length) return div('panel', div('empty', tx('h2', null, 'No protocols match your active filters'), tx('p', null, 'Clear search or reset filters.'), btn('btn primary', 'Reset all filters', resetFilters)));
  const maxFdv = filtered.reduce((m, r) => Math.max(m, r.implied_value_usd), 1), mod = isSandboxModified(), tbody = el('tbody');
  filtered.forEach((r) => {
    const ch = r.chains || [], chTxt = ch.length ? ch.slice(0, 2).join(', ') + (ch.length > 2 ? ` +${ch.length - 2}` : '') : 'unlisted';
    const fCls = r.change_7d == null ? 'flow-flat' : r.change_7d >= 0 ? 'flow-pos' : 'flow-neg', pinned = state.pinned.includes(r.slug);
    const delta = mod && r.rank_delta !== 0 ? tx('span', r.rank_delta > 0 ? 'delta-up' : 'delta-dn', `${r.rank_delta > 0 ? '▲' : '▼'}${Math.abs(r.rank_delta)}`) : null;
    tbody.appendChild(el('tr', { class: 'clickable', 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0', onclick: () => openProtocolDetail(r.slug), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProtocolDetail(r.slug); } } },
      el('td', null, div('rank-cell', btn('pin-btn', pinned ? '✓' : '+', (e) => togglePin(r.slug, e), { 'aria-pressed': pinned ? 'true' : 'false', title: 'Pin to compare' }), el('span', { class: `rank-dot ${r.tier === 'watchlist' ? 'wl' : 'er'}`, 'aria-hidden': 'true' }), tx('span', null, `#${r.live_rank}`), delta)),
      el('td', null, div('proto-cell', div('proto-top', tx('span', 'proto-name', r.name), tx('span', `tier-tag ${r.tier === 'watchlist' ? 'wl' : 'er'}`, r.tier === 'watchlist' ? 'Watchlist' : 'Early')), tx('span', 'proto-sub', `${r.category || 'Other'} · ${chTxt}`))),
      tx('td', 'num-right', fmtUsd(r.tvl_usd)), tx('td', `num-right ${fCls}`, fmtPct(r.change_7d)),
      el('td', { class: `num-right ${r.age_source === 'imputed-median' ? 'age-imp' : ''}`, title: r.age_source === 'imputed-median' ? 'listed_at null -> imputed median' : `listed_at ${r.listed_at}`, text: fmtAge(r.effective_age_days, r.age_source) }),
      el('td', { class: 'num-right mult-cell' }, tx('span', null, `${r.peer_multiple.toFixed(2)}x`), tx('small', null, `w=${Math.round(r.shrinkage_weight * 100)}% · ${r.peer_comp_count}c`)),
      el('td', { class: 'num-right' }, el('span', { class: `conf-tag ${r.confidence_tier}`, title: r.confidence_note, text: `${r.confidence_score} ${r.confidence_tier}` })),
      el('td', null, div('fdv-wrap', div('fdv-bar', el('i', { style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxFdv) * 100))}%` })), div('fdv-val', tx('b', null, fmtUsd(r.implied_value_usd)), tx('small', null, `${fmtUsd(r.low_usd)}–${fmtUsd(r.high_usd)}`)))),
      el('td', null, div('plan-cell', el('span', { class: 'plan-pill' }, `${r.strategy_tag} · `, tx('b', null, `$${r.capital_usd + r.split_capital_usd} · ${r.hold_days}d`)), tx('span', 'open-link', 'Ledger →'))),
    ));
  });
  return div('panel',
    div('table-wrap', mkTable([sortTh('implied', 'Rank', false), sortTh('name', 'Protocol & Chains', false), sortTh('tvl', 'TVL', true), sortTh('growth', '7d Flow', true), sortTh('age', 'Age', true), sortTh('mult', 'Peer Mult', true), sortTh('conf', 'Conf', true), sortTh('implied', 'Implied FDV (Low–High)', true), tx('th', null, 'Farm Plan & Cap')], tbody)),
    div('table-foot', tx('span', null, 'Click any row for quartile bands, shrinkage, Total Farm Ledger & 5 sourced steps (~* = imputed median age).'), tx('span', 'num', `${DATA.quarantined_count} excluded via classifyNoise()`)),
  );
}

const mkThs = (arr) => arr.map((x) => (typeof x === 'string' ? tx('th', null, x) : tx('th', x[0], x[1])));
const chipBtn = (label, active, onClick) => btn('chip', label, onClick, { 'aria-pressed': active ? 'true' : 'false' });

function renderQuarantineView() {
  const buckets = Object.entries(DATA.quarantine_buckets).sort((a, b) => b[1] - a[1]);
  const needle = state.q.trim().toLowerCase();
  const list = DATA.quarantined.filter((q) => (state.qBucket === 'all' || q.bucket === state.qBucket) && (!needle || `${q.name} ${q.slug} ${q.category || ''} ${q.bucket} ${q.rule}`.toLowerCase().includes(needle)));
  const exclTvl = list.reduce((s, r) => s + r.tvl_usd, 0), tbody = el('tbody');
  list.forEach((q, i) => {
    const lr = classifyNoise(q, DATA.floor_usd);
    tbody.appendChild(el('tr', null, tx('td', 'num', String(i + 1)),
      el('td', null, div('proto-cell', div('proto-top', tx('span', 'proto-name', q.name), tx('span', 'tier-tag noise', q.bucket)), tx('span', 'proto-sub', `${q.category || 'Other'} · ${(q.chains || []).slice(0, 3).join(', ')}`))),
      tx('td', 'num-right', fmtUsd(q.tvl_usd)), tx('td', 'num-right', q.listed_at || 'null (unlisted)'), tx('td', 'num', lr ? lr.rule : q.rule), tx('td', null, 'Quarantined')));
  });
  const search = el('input', { type: 'search', placeholder: 'Filter quarantined (WBTC, Binance, Bridge, USDT0)...', value: state.q });
  search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });
  return el('section', { style: 'display:grid;gap:10px;' },
    div('card',
      div('card-head', tx('span', 'card-title', `Wrapped, Bridge, Staked & CEX Quarantine (${DATA.quarantined_count} Excluded)`), tx('span', 'card-hint', `✓ ${QUARANTINE_VERIFIED}/${DATA.quarantined_count} verified by classifyNoise()`)),
      el('p', { style: 'font-size:11.5px;color:var(--mut);margin-bottom:7px;', text: 'Tickerless DefiLlama entries representing CEXs, bridges, wrapped/staked assets (WBTC, Binance staked ETH, Coinbase Bridge, USDT0), versioned pools, or parent sub-products—quarantined to keep the radar on true pre-token launches.' }),
      div('pulse-chips', chipBtn(`All (${DATA.quarantined_count})`, state.qBucket === 'all', () => { state.qBucket = 'all'; writeHash(); render(); }), buckets.map(([b, n]) => chipBtn(`${b} (${n})`, state.qBucket === b, () => { state.qBucket = b; writeHash(); render(); }))),
      el('div', { class: 'controls', style: 'padding:6px 0 0;border:0;' }, div('ctrl-search', search), tx('span', 'active-pill', `${list.length} shown · ${fmtUsd(exclTvl)} TVL`)),
    ),
    div('panel', div('table-wrap', mkTable(mkThs(['#', 'Quarantined Protocol & Bucket', ['num-col', 'TVL'], ['num-col', 'Listed At'], 'classifyNoise() Rule', 'Status']), tbody))),
  );
}

function renderLiveTable(bench) {
  const secs = [...new Set(DATA.live_comps.map((r) => r.sector))].sort();
  const list = DATA.live_comps.filter((r) => state.liveSector === 'all' || r.sector === state.liveSector), tbody = el('tbody');
  list.forEach((r, i) => tbody.appendChild(el('tr', null, tx('td', 'num', String(i + 1)),
    el('td', null, div('proto-cell', div('proto-top', tx('span', 'proto-name', r.name), r.symbol ? tx('span', 'tier-tag live', r.symbol) : null), tx('span', 'proto-sub', `${r.category || 'Other'} · ${r.sector}`))),
    tx('td', 'num-right', fmtUsd(r.tvl_usd)), tx('td', 'num-right', fmtUsd(r.mcap_usd)), tx('td', 'num-right', `${r.mcap_tvl.toFixed(2)}x`),
    tx('td', `num-right ${r.change_7d == null ? 'flow-flat' : r.change_7d >= 0 ? 'flow-pos' : 'flow-neg'}`, fmtPct(r.change_7d)), el('td', null, tx('span', 'tier-tag live', 'Live comp')))));
  return div('panel',
    el('div', { class: 'table-foot', style: 'border-top:0;border-bottom:1px solid var(--b);' },
      tx('strong', null, `${DATA.live_comps.length} Clean Live-Token DeFi Comps Feeding derivePeerBenchmarks()`),
      el('div', { class: 'pulse-chips', style: 'margin:0;' }, chipBtn(`All (${DATA.live_comps.length})`, state.liveSector === 'all', () => { state.liveSector = 'all'; render(); }), secs.map((s) => chipBtn(`${s} (${bench.sectors[s]?.live_count || 0})`, state.liveSector === s, () => { state.liveSector = s; render(); }))),
    ),
    div('table-wrap', mkTable(mkThs(['#', 'Protocol & Ticker', ['num-col', 'TVL'], ['num-col', 'Market Cap'], ['num-col', 'MCap/TVL'], ['num-col', '7d Flow'], 'Role']), tbody)),
  );
}

function renderSandboxPanel() {
  const d = DATA.config;
  const sl = (l, v, min, max, st, fmt, hint, fn) => { const inp = el('input', { type: 'range', min, max, step: st, value: v }); inp.addEventListener('input', () => { fn(parseFloat(inp.value)); render(); }); return div('slider-box', div('slider-top', tx('span', null, l), tx('b', null, fmt(v))), inp, tx('small', null, hint)); };
  return el('section', { class: 'card' },
    div('card-head', tx('span', 'card-title', 'Empirical Bayes Sandbox — Re-runs derivePeerBenchmarks() + computeImpliedValue()'), btn('btn', 'Reset', () => { cfg = { ...d }; sandboxScale = 1; render(); })),
    div('sandbox-grid',
      sl('Shrinkage k', cfg.category_prior_k, 1, 15, 1, (v) => `k=${v}`, 'Pulls sparse cats to prior', (v) => { cfg.category_prior_k = v; }),
      sl('Peer Scale', sandboxScale, 0.5, 1.5, 0.05, (v) => `${v.toFixed(2)}x`, 'Scales live MCap/TVL', (v) => { sandboxScale = v; }),
      sl('7d Weight', cfg.growth_weight, 0, 0.8, 0.05, (v) => v.toFixed(2), `Default ${d.growth_weight}`, (v) => { cfg.growth_weight = v; }),
      sl('Maturity', cfg.maturity_range, 0.1, 0.8, 0.05, (v) => `+${v.toFixed(2)}x`, '3y survival bonus', (v) => { cfg.maturity_range = v; }),
      sl('Chains', cfg.chain_weight, 0, 0.12, 0.01, (v) => `+${(v * 100).toFixed(0)}%/log2`, 'Multi-chain weight', (v) => { cfg.chain_weight = v; }),
      sl('Alloc %', cfg.airdrop_alloc_pct, 3, 15, 1, (v) => `${v}% FDV`, 'Ledger return est.', (v) => { cfg.airdrop_alloc_pct = v; }),
    ),
  );
}

function renderMethodologyCard(bench) {
  const secs = Object.keys(bench.sectors).sort((a, b) => bench.sectors[b].shrunk_median - bench.sectors[a].shrunk_median);
  const tbody = el('tbody', null, secs.map((s) => { const b = bench.sectors[s]; return el('tr', null, tx('td', null, s), tx('td', 'num-right', `${b.live_count} (${Math.round(b.shrinkage_weight * 100)}%)`), tx('td', 'num-right', `${b.shrunk_p25.toFixed(2)}x`), el('td', { class: 'num-right', style: 'font-weight:700;color:var(--em);', text: `${b.shrunk_median.toFixed(2)}x` }), tx('td', 'num-right', `${b.shrunk_p75.toFixed(2)}x`)); }));
  return el('section', { class: 'method-grid' },
    div('card',
      div('card-head', tx('span', 'card-title', `In-Browser Valuation Engine (${DATA.model_version})`), tx('span', 'card-hint', 'No hardcoded names')),
      div('formula-box',
        div(null, tx('em', null, 'w_cat'), ` = n/(n+${cfg.category_prior_k})  |  `, tx('em', null, 'PeerMult(q)'), ' = w·Q_cat + (1-w)·Q_sector'),
        div(null, tx('em', null, 'Low/Base/High FDV'), ' = TVL × PeerMult(P25|P50|P75) × Growth(7d) × Maturity(age) × Chains'),
        div(null, tx('em', null, 'Confidence'), ' = 50·w + 20·IQR_tightness + 30·completeness (listed_at +14, 7d +10, meta +6)'),
      ),
      el('p', { style: 'font-size:11px;color:var(--mut);line-height:1.4;', text: `Derived live from ${bench.live_comp_count} DeFi comps (${AUDIT_MATCHES}/${DATA.board_size} match board.json). Null listed_at imputes ${bench.median_pretoken_age_days}d median, widens bands ±8%, -14 conf.` }),
    ),
    div('card',
      div('card-head', tx('span', 'card-title', 'Macro-Sector Quartile Priors'), tx('span', 'card-hint', `Global ${bench.global_median.toFixed(2)}x [${bench.global_p25.toFixed(2)}-${bench.global_p75.toFixed(2)}]`)),
      mkTable(mkThs(['Sector', ['num-col', 'n (w)'], ['num-col', 'P25'], ['num-col', 'Shrunk P50'], ['num-col', 'P75']]), tbody, 'bench-mini'),
    ),
  );
}

// --- Detail Slide-Over & Side-by-Side Compare Modal ---
const dialog = el('dialog', { class: 'detail', id: 'protocol-detail', 'aria-labelledby': 'detail-proto-title' });
dialog.addEventListener('close', () => {
  dialog.classList.remove('wide');
  if (state.selected !== null) { state.selected = null; writeHash(); root.querySelector('tr[data-selected="true"]')?.setAttribute('data-selected', 'false'); }
});

function openCompareModal(rows) {
  dialog.classList.add('wide'); dialog.textContent = '';
  const plans = rows.map((r) => buildFarmPlan(r));
  const specs = [
    ['Category', (r) => `${r.category || 'Other'} (${r.tier})`], ['TVL / 7d', (r) => `${fmtUsd(r.tvl_usd)} (${fmtPct(r.change_7d)})`],
    ['Age', (r) => `${fmtAge(r.effective_age_days, r.age_source)} (${r.age_source})`], ['Peer & Shrinkage', (r) => `${r.peer_multiple.toFixed(2)}x (w=${Math.round(r.shrinkage_weight * 100)}%, n=${r.peer_comp_count})`],
    ['Low/Base/High FDV', (r) => `${fmtUsd(r.low_usd)} / ${fmtUsd(r.implied_value_usd)} / ${fmtUsd(r.high_usd)}`], ['Confidence', (r) => `${r.confidence_score}/100 (${r.confidence_tier})`],
    ['Capital / Cost', (_r, p) => `$${p.ledger.total_capital_usd} / ~$${p.ledger.est_total_cost_usd}`], ['Est. Return', (_r, p) => `${fmtDollar(p.ledger.return_low_usd)}–${fmtDollar(p.ledger.return_high_usd)}`],
    ['Payback', (_r, p) => p.ledger.payback_summary],
  ];
  dialog.appendChild(div('detail-head', div(null, tx('div', 'detail-kicker', `Compare · ${rows.length} Protocols`), el('h2', { id: 'detail-proto-title', tabindex: '-1', text: rows.map((r) => r.name).join(' vs ') })), btn('btn', 'Close ✕', () => dialog.close())));
  dialog.appendChild(el('div', { class: 'table-wrap', style: 'margin-top:10px;' }, mkTable([tx('th', null, 'Metric'), ...rows.map((r) => tx('th', 'num-col', `${r.name} (#${r.live_rank})`))], el('tbody', null, specs.map(([l, fn]) => el('tr', null, tx('th', null, l), rows.map((r, i) => tx('td', 'num-right', fn(r, plans[i])))))))));
  if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
}

function openProtocolDetail(slug) {
  const row = evaluateBoard().rows.find((r) => r.slug === slug);
  if (!row) return;
  dialog.classList.remove('wide'); state.selected = slug; writeHash();
  const baseRow = DATA.rows.find((r) => r.slug === slug), ver = computeImpliedValue(baseRow, BASE_BENCH, DATA.config, 1.0);
  const plan = buildFarmPlan(row), lg = plan.ledger, ch = row.chains || [];
  const box = (cls, [l, v, s]) => div(cls, tx('span', null, l), tx('b', null, v), tx('small', null, s));

  dialog.textContent = '';
  dialog.appendChild(div('detail-head',
    div(null,
      div('detail-kicker', tx('span', `tier-tag ${row.tier === 'watchlist' ? 'wl' : 'er'}`, row.tier === 'watchlist' ? 'Watchlist Floor' : 'Early Discovery'), tx('span', `conf-tag ${row.confidence_tier}`, `Conf ${row.confidence_score}/100 (${row.confidence_tier})`), tx('span', null, `Rank #${row.live_rank} · ${row.category || 'Other'} (${row.sector})`)),
      el('h2', { id: 'detail-proto-title', tabindex: '-1', text: row.name }),
      div('chain-list', ch.slice(0, 8).map((c) => tx('span', 'chain-pill', c)), ch.length > 8 ? tx('span', 'chain-pill', `+${ch.length - 8} more`) : null),
    ),
    btn('btn', 'Close ✕', () => dialog.close(), { 'aria-label': 'Close detail' }),
  ));
  dialog.appendChild(el('section', { class: 'detail-block' },
    el('h3', null, tx('span', null, 'Valuation Band (Low / Base / High & Shrinkage)'), tx('span', 'card-hint', row.confidence_note)),
    div('val-hero',
      box('val-stat main', ['Base Implied FDV', fmtUsd(row.implied_value_usd), `Low ${fmtUsd(row.low_usd)} · High ${fmtUsd(row.high_usd)}`]),
      box('val-stat', ['Peer Band', `${row.peer_multiple.toFixed(2)}x`, `P25 ${row.peer_low.toFixed(2)}x–P75 ${row.peer_high.toFixed(2)}x`]),
      box('val-stat', ['Shrinkage & Conf', `w=${Math.round(row.shrinkage_weight * 100)}%`, `${row.peer_comp_count} comp${row.peer_comp_count === 1 ? '' : 's'} · ${row.confidence_score}/100`]),
    ),
    div('eq-grid', [
      ['TVL', fmtUsd(row.tvl_usd), 'snapshot'], ['Peer', `×${row.peer_multiple.toFixed(2)}`, `w=${Math.round(row.shrinkage_weight * 100)}%`],
      ['7d Flow', `×${row.growth_multiplier.toFixed(2)}`, fmtPct(row.change_7d)], ['Maturity', `×${row.maturity_multiplier.toFixed(2)}`, row.age_source === 'listed_at' ? `${row.age_days}d` : `${row.effective_age_days}d est`],
      ['Chains', `×${row.chain_multiplier.toFixed(2)}`, `${ch.length} chains`],
    ].map((x) => box('eq-cell', x))),
    tx('div', 'verify-line', `${ver.implied_value_usd === baseRow.implied_value_usd ? `✓ Recomputed from ${DATA.live_comps.length} comps via derivePeerBenchmarks()+computeImpliedValue(): ` : '⚠ Drift: '}${fmtUsd(ver.implied_value_usd)} matches board.json`),
  ));
  dialog.appendChild(el('section', { class: 'detail-block' },
    el('h3', null, tx('span', null, 'Farm Playbook & Total Ledger'), tx('span', 'card-hint', `${row.strategy_tag} · ${cfg.airdrop_alloc_pct}% alloc`)),
    div('farm-strip', [
      ['Capital', `$${lg.total_capital_usd}`, `$${lg.capital_usd} + $${lg.split_capital_usd}`],
      ['Est. Cost', `~$${lg.est_total_cost_usd}`, `$${lg.est_gas_usd} gas + $${lg.est_fees_usd} fee`],
      ['Return Band', `${fmtDollar(lg.return_low_usd)}–${fmtDollar(lg.return_high_usd)}`, `Base ${fmtDollar(lg.return_base_usd)} (net ${lg.net_base_usd >= 0 ? '+' : ''}${fmtDollar(lg.net_base_usd)})`],
      ['Payback', `${plan.hold}d · ${lg.cost_coverage.toFixed(1)}x`, lg.cost_coverage >= 1 ? 'Cost covered' : `Scale >=$${lg.breakeven_capital_usd}`],
    ].map((x) => box('farm-kv', x))),
    el('ol', { class: 'step-list' }, plan.steps.map((st, idx) => el('li', { class: 'step-item' },
      div('step-top', tx('span', 'step-phase', `${idx + 1} · ${st.phase}`), tx('span', 'step-action', st.action)),
      tx('div', 'step-src', `Source: ${st.source}`),
      div('step-meta', el('span', null, tx('strong', null, 'Cost: '), st.cost), el('span', null, tx('strong', null, 'Time: '), st.time), el('span', null, tx('strong', null, 'Output: '), st.output)),
    ))),
  ));
  dialog.appendChild(el('section', { class: 'detail-block' },
    el('h3', null, tx('span', null, 'Risks & Caveat')),
    el('ul', { class: 'risk-list' }, (row.risk_flags || []).map((f) => tx('li', null, `• ${f}`))),
    tx('p', 'caveat', `DefiLlama records no token for ${row.name} (${DATA.as_of}); not proof none exists. Implied values & return bands are model estimates, not advice.`),
  ));
  if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  dialog.querySelector('#detail-proto-title')?.focus({ preventScroll: true });
}

function render() {
  const { bench, rows: allRows } = evaluateBoard(), filtered = filterAndSortRows(allRows);
  root.textContent = ''; root.appendChild(renderMasthead());
  const shell = el('main', { class: 'shell' }, renderHeroAndKpis(filtered, bench));
  if (state.tab === 'quarantine') shell.appendChild(renderQuarantineView());
  else if (state.tab === 'live') shell.appendChild(renderLiveTable(bench));
  else {
    shell.appendChild(state.tab === 'sandbox' ? renderSandboxPanel() : renderSignalStrip(allRows, bench));
    shell.appendChild(renderControls(allRows, filtered));
    const cBar = renderCompareBar(allRows);
    if (cBar) shell.appendChild(cBar);
    shell.appendChild(renderBoardTable(filtered));
  }
  shell.appendChild(renderMethodologyCard(bench));
  root.appendChild(shell);
  if (!dialog.isConnected) root.appendChild(dialog);
  root.setAttribute('aria-busy', 'false');
  if (state.selected) openProtocolDetail(state.selected);
}

readHash(); render();
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dialog.open) dialog.close();
  if (e.key === '/' && !dialog.open && document.activeElement?.tagName !== 'INPUT') {
    const box = document.getElementById('radar-search');
    if (box) { e.preventDefault(); box.focus(); }
  }
});
})();
