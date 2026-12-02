// Token Radar — Static Interactive Dashboard (zero network, zero frameworks).
// Reads window.RADAR (emitted by main.ts alongside dashboard/) and independently recomputes
// Empirical Bayes peer-multiple valuations and category/chain farm playbooks from snapshot data.

(() => {
  'use strict';

  const DATA = window.RADAR;
  if (!DATA) return;

  const root = document.getElementById('radar-root');
  let cfg = { ...DATA.config };
  let sandboxScale = 1.0;

  const state = {
    tab: 'board', q: '', category: 'all', sector: 'all', chain: 'all',
    tier: 'all', sort: 'implied', dir: -1, selected: null,
  };

  // --- Formatters & numeric helpers ---
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const round4 = (n) => Math.round(n * 1e4) / 1e4;

  function fmtUsd(n) {
    if (n == null || !isFinite(n)) return 'n/a';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `$${Math.round(n / 1e3)}K`;
    return `$${Math.round(n)}`;
  }

  function fmtPct(n) {
    return n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function fmtAge(days) {
    if (days == null) return 'unlisted';
    return days >= 365 ? `${(days / 365).toFixed(1)}y` : `${Math.max(0, Math.round(days))}d`;
  }

  // --- Empirical Bayes valuation engine (exact mirror of lib/model.ts) ---
  function computeImpliedValue(row, activeCfg, multScale) {
    const peerMult = round4(row.peer_multiple * multScale);
    const growthPct = round4(clamp(row.change_7d ?? 0, activeCfg.growth_floor, activeCfg.growth_cap));
    const growthMult = round4(1 + (growthPct / 100) * activeCfg.growth_weight);
    const effAge = row.age_days ?? DATA.benchmarks.median_pretoken_age_days;
    const maturityMult = round4(
      activeCfg.maturity_floor + (Math.min(Math.max(effAge, 0), activeCfg.maturity_days) / activeCfg.maturity_days) * activeCfg.maturity_range,
    );
    const chainMult = round4(1 + activeCfg.chain_weight * Math.min(Math.log2(Math.max(1, (row.chains || []).length)), activeCfg.chain_log_cap));
    const implied = Math.max(1, Math.round(row.tvl_usd * peerMult * growthMult * maturityMult * chainMult));
    const estPool = Math.max(1, Math.round(implied * (activeCfg.airdrop_alloc_pct / 100)));
    const estYield1k = Math.max(1, Math.round((estPool / Math.max(1, row.tvl_usd)) * 1000));
    return {
      peer_multiple: peerMult, growth_pct: growthPct, growth_multiplier: growthMult,
      maturity_multiplier: maturityMult, chain_multiplier: chainMult, implied_value_usd: implied,
      low_usd: Math.max(1, Math.round(implied * 0.65)), high_usd: Math.max(implied, Math.round(implied * 1.45)),
      est_airdrop_pool_usd: estPool, est_yield_per_1k_usd: estYield1k,
    };
  }

  function isSandboxModified() {
    const d = DATA.config;
    return sandboxScale !== 1 || cfg.growth_weight !== d.growth_weight || cfg.maturity_range !== d.maturity_range
      || cfg.chain_weight !== d.chain_weight || cfg.airdrop_alloc_pct !== d.airdrop_alloc_pct;
  }

  function evaluateBoardRows() {
    const mod = isSandboxModified();
    const out = DATA.rows.map((r) => mod
      ? { ...r, ...computeImpliedValue(r, cfg, sandboxScale), live_rank: r.rank, rank_delta: 0 }
      : { ...r, live_rank: r.rank, rank_delta: 0 });
    if (mod) {
      out.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
      out.forEach((r, i) => { r.live_rank = i + 1; r.rank_delta = r.rank - r.live_rank; });
    }
    return out;
  }

  // --- Chain gas profile & concrete 5-step farm playbook engine (mirrors lib/model.ts) ---
  function gasProfileFor(chain) {
    const c = (chain || '').toLowerCase();
    if (c === 'ethereum') return { setupGas: 12, weeklyGas: 4, note: 'fund a dedicated EVM wallet during off-peak UTC hours (gas ~5-15 gwei)' };
    if (/solana|sui|stellar|algorand|tron|aptos|ton|ripple|noble/.test(c)) {
      return { setupGas: 1, weeklyGas: 0.25, note: `fund a dedicated ${chain} wallet with native gas (<$1 covers dozens of transactions)` };
    }
    if (/base|arbitrum|optimism|polygon|ink|monad|unichain|scroll|linea|avalanche|binance|flare|plume|plasma|berachain|katana|corn|arc|pharos/.test(c)) {
      return { setupGas: 2, weeklyGas: 0.5, note: `bridge USDC/ETH to ${chain} via an official bridge into a dedicated farming wallet` };
    }
    return { setupGas: 4, weeklyGas: 1, note: `prepare a dedicated ${chain} wallet with native gas reserve for approvals and unwinds` };
  }

  function buildFarmPlan(row) {
    const chains = row.chains || [];
    const primary = chains[0] || 'its primary chain';
    const secondary = chains[1] || null;
    const gas = gasProfileFor(primary);
    const secGas = secondary ? gasProfileFor(secondary) : gas;
    const cap = row.capital_usd;
    const split = Math.round(cap * 0.35);
    const hold = row.hold_days;
    const weeks = Math.max(4, Math.round(hold / 7));
    const secSetupGas = Math.max(1, Math.round(secGas.setupGas * (secondary ? 0.85 : 0.6)));
    const c = (row.category || '').toLowerCase();
    const n = row.name;
    const estShare = Math.max(1, Math.round(((cap + split) / 1000) * row.est_yield_per_1k_usd));

    let mid;
    if (c.includes('curator')) {
      mid = [
        { phase: 'Deploy', action: `Deposit $${cap} USDC into ${n}'s highest-liquidity curated vault on ${primary}, verifying curator fee and cap utilization.`, cost: `$${cap} principal + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Diversify', action: secondary ? `Allocate $${split} into a second ${n} curated vault on ${secondary} so wallet history spans multiple curated markets and chains.` : `Split $${split} into a secondary ${n} collateral vault on ${primary} to qualify for multi-vault depositor tiers.`, cost: `$${split} principal + ~$${secSetupGas} gas`, time: '10 min setup' },
        { phase: 'Cadence', action: `Check vault APY and re-deposit or rebalance once every 14 days across ${weeks} weeks to register recurring active epochs without churning gas.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks * 0.6))} gas total`, time: `10 min biweekly (${hold}d hold)` },
      ];
    } else if (c.includes('allocator')) {
      mid = [
        { phase: 'Deploy', action: `Deposit $${cap} of USDC or ETH into ${n}'s flagship capital-allocator vault on ${primary} and retain the minted receipt token.`, cost: `$${cap} principal + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Compose', action: secondary ? `Deploy $${split} on ${secondary} through ${n} and pair the receipt token in an eligible lending or liquidity integration if listed.` : `Use ${n}'s receipt token in one ecosystem integration on ${primary} (or add $${split} to a second strategy tier) to stack multiplier points.`, cost: `$${split} principal + ~$${secSetupGas} gas`, time: '15 min setup' },
        { phase: 'Cadence', action: `Verify epoch accruals weekly for ${hold} days and check withdrawal queue cooldowns before scheduling any rebalance.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas over ${weeks}w`, time: `10 min/week (${hold}d hold)` },
      ];
    } else if (/lend|cdp|collateral/.test(c)) {
      mid = [
        { phase: 'Deploy', action: `Supply $${cap} of blue-chip collateral (USDC/ETH) to ${n}'s main market on ${primary} to start accruing supplier share.`, cost: `$${cap} collateral + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Borrow', action: `Borrow ~35% LTV ($${Math.round(cap * 0.35)}) in stablecoins against your ${n} deposit on ${primary} for dual supply-and-borrow points while keeping health factor > 2.0.`, cost: `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} gas + net spread (~1-3% APR)`, time: '10 min setup' },
        { phase: 'Cadence', action: `Monitor health factor weekly and repay/re-borrow a small tranche every 10-14 days across ${hold} days to keep active borrower timestamps fresh.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas total`, time: `10 min/week (${hold}d hold)` },
      ];
    } else if (/dex|liquidity|farm|leveraged/.test(c)) {
      mid = [
        { phase: 'Deploy', action: `Provide $${cap} balanced liquidity to ${n}'s highest-volume stable or major pair on ${primary} inside a wide range to curb impermanent loss.`, cost: `$${cap} LP capital + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Volume', action: `Execute 3-4 organic spot swaps ($${Math.round(cap * 0.4)} each) across distinct pools on ${n} (${primary}${secondary ? ` and ${secondary}` : ''}) to build taker volume.`, cost: `~$${Math.max(1, Math.round(cap * 0.005))} fees + ~$${Math.max(1, Math.round(gas.weeklyGas * 3))} gas`, time: '15 min week 1' },
        { phase: 'Cadence', action: `Harvest LP fees, re-center ranges if needed, and log at least 1 qualifying swap per week across a ${hold}-day continuous LP window.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas + LP fee offset`, time: `15 min/week (${hold}d hold)` },
      ];
    } else if (/rwa|stable|cedefi/.test(c)) {
      mid = [
        { phase: 'Deploy', action: `Verify onboarding eligibility on ${n}, then mint or acquire $${cap} of its yield-bearing RWA/stable asset on ${primary}.`, cost: `$${cap} principal + ~$${gas.setupGas} gas/mint fee`, time: '20 min setup' },
        { phase: 'Utilize', action: secondary ? `Hold ${n} on ${primary} and test secondary liquidity or staking on ${secondary} with $${split} for cross-chain holder snapshots.` : `Stake or wrap $${split} of ${n}'s yield asset in its native savings or ecosystem pool on ${primary} rather than leaving it idle.`, cost: `$${split} principal + ~$${secSetupGas} gas`, time: '10 min setup' },
        { phase: 'Cadence', action: `Hold continuously across at least ${hold} days of yield-accrual epochs and verify secondary DEX or direct redemption liquidity weekly.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * 2))} gas (low churn)`, time: `5 min/week (${hold}d hold)` },
      ];
    } else if (/basis|yield|index/.test(c)) {
      mid = [
        { phase: 'Deploy', action: `Deposit $${cap} USDC into ${n}'s core delta-neutral basis or yield vault on ${primary}, noting current funding rate and maturity date.`, cost: `$${cap} principal + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Optimize', action: `Split $${split} into a locked or PT/YT yield tranche on ${n} (${primary}${secondary ? `/${secondary}` : ''}) where time-weighted multipliers apply.`, cost: `$${split} principal + ~$${secSetupGas} gas`, time: '10 min setup' },
        { phase: 'Cadence', action: `Track funding/yield spread weekly and roll matured positions forward for at least ${hold} days across multiple reward epochs.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas total`, time: `10 min/week (${hold}d hold)` },
      ];
    } else if (/derivative|perpetual|prediction|otc/.test(c)) {
      mid = [
        { phase: 'Deploy', action: `Deposit $${cap} USDC margin into ${n} on ${primary} and verify maker/taker fee schedule and liquidation buffers.`, cost: `$${cap} margin + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Trade', action: `Open low-leverage (1-2x) delta-hedged positions or liquid market orders totaling 4-6x margin volume on ${n} across active markets.`, cost: `~$${Math.max(2, Math.round(cap * 0.015))} trading fees + spread`, time: '20 min week 1' },
        { phase: 'Cadence', action: `Maintain active margin and open interest with 1-2 controlled trades per week over ${hold} days for sustained trader-epoch history.`, cost: `~$${Math.max(2, Math.round(gas.weeklyGas * weeks + cap * 0.01))} fees & gas`, time: `15 min/week (${hold}d hold)` },
      ];
    } else {
      mid = [
        { phase: 'Deploy', action: `Deposit or stake $${cap} of native/USDC capital into ${n}'s primary contract on ${primary} and keep the receipt position active.`, cost: `$${cap} principal + ~$${gas.setupGas} gas`, time: '15 min setup' },
        { phase: 'Engage', action: secondary ? `Perform a secondary $${split} interaction on ${n} via ${secondary} so your wallet registers multi-chain protocol usage.` : `Complete a secondary protocol interaction (delegate, compound, or governance/routing) on ${n} (${primary}) to avoid single-tx flags.`, cost: `$${split} optional principal + ~$${secSetupGas} gas`, time: '10 min setup' },
        { phase: 'Cadence', action: `Log one onchain maintenance action every 7-14 days and hold through at least ${hold} days of continuous protocol snapshots.`, cost: `~$${Math.max(1, Math.round(gas.weeklyGas * weeks))} gas over ${weeks}w`, time: `10 min/week (${hold}d hold)` },
      ];
    }

    const prep = {
      phase: 'Prep',
      action: `On ${primary}, ${gas.note}; keep seed backup offline and isolate farming approvals for ${n}.`,
      cost: `~$${Math.max(1, Math.round(gas.setupGas * 0.5))} initial gas reserve`,
      time: '5 min prep',
    };
    const verify = {
      phase: 'Verify',
      action: row.change_7d != null && row.change_7d <= -10
        ? `Because ${n}'s 7d TVL moved ${row.change_7d.toFixed(1)}%, verify exit liquidity before unwinding; check official points page (est. ~$${estShare} share on $${cap + split} at ${cfg.airdrop_alloc_pct}% alloc).`
        : `Before unwinding after day ${hold}, verify ${n}'s official points/rewards tracker (est. ~$${estShare} pro-rata share on $${cap + split} at ${cfg.airdrop_alloc_pct}% alloc) and archive tx hashes.`,
      cost: '$0 verification (normal unwind gas only)',
      time: '10 min at exit',
    };
    return { capital: cap, splitCap: split, estGas: row.est_gas_usd, hold, steps: [prep, ...mid, verify] };
  }

  // --- DOM & SVG builders ---
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, String(v));
      }
    }
    const append = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(append);
      else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    };
    children.forEach(append);
    return node;
  }

  const radarMarkEl = () => el('span', { class: 'brand-logo', 'aria-hidden': 'true' });

  // --- Hash state ---
  function readHash() {
    const p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('cat')) state.category = p.get('cat');
    if (p.get('sector')) state.sector = p.get('sector');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('tier')) state.tier = p.get('tier');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir')) state.dir = p.get('dir') === 'asc' ? 1 : -1;
    if (p.get('p')) state.selected = p.get('p');
  }

  function writeHash() {
    const p = new URLSearchParams();
    if (state.tab !== 'board') p.set('tab', state.tab);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('cat', state.category);
    if (state.sector !== 'all') p.set('sector', state.sector);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.tier !== 'all') p.set('tier', state.tier);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.dir !== -1) p.set('dir', 'asc');
    if (state.selected) p.set('p', state.selected);
    const s = p.toString();
    window.history.replaceState(null, '', s ? `#${s}` : window.location.pathname + window.location.search);
  }

  const hasActiveFilters = () =>
    state.q.trim() !== '' || state.category !== 'all' || state.sector !== 'all' || state.chain !== 'all' || state.tier !== 'all';

  function resetFilters() {
    state.q = ''; state.category = 'all'; state.sector = 'all'; state.chain = 'all'; state.tier = 'all';
    writeHash(); render();
  }

  function filterAndSortRows(allRows) {
    const q = state.q.trim().toLowerCase();
    const list = allRows.filter((r) => {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.sector !== 'all' && r.sector !== state.sector) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (state.tier === 'watchlist' && r.tier !== 'watchlist') return false;
      if (state.tier === 'early' && r.tier !== 'early') return false;
      if (state.tier === 'growing' && (r.change_7d == null || r.change_7d <= 0)) return false;
      if (state.tier === 'multichain' && (r.chains || []).length < 3) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category || ''} ${r.sector} ${r.strategy_tag} ${(r.chains || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const k = state.sort, d = state.dir;
    return list.slice().sort((a, b) => {
      const av = k === 'name' ? a.name.toLowerCase() : k === 'tvl' ? a.tvl_usd : k === 'growth' ? (a.change_7d ?? -9999)
        : k === 'age' ? (a.age_days ?? 99999) : k === 'mult' ? a.peer_multiple : k === 'yield' ? a.est_yield_per_1k_usd : a.implied_value_usd;
      const bv = k === 'name' ? b.name.toLowerCase() : k === 'tvl' ? b.tvl_usd : k === 'growth' ? (b.change_7d ?? -9999)
        : k === 'age' ? (b.age_days ?? 99999) : k === 'mult' ? b.peer_multiple : k === 'yield' ? b.est_yield_per_1k_usd : b.implied_value_usd;
      if (av < bv) return -d;
      if (av > bv) return d;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // --- UI Sections ---
  function renderMasthead() {
    const tabBtn = (id, label) => el('button', {
      type: 'button', 'aria-pressed': state.tab === id ? 'true' : 'false', text: label,
      onclick: () => { state.tab = id; writeHash(); render(); },
    });
    return el('header', { class: 'masthead' },
      el('div', { class: 'masthead-inner' },
        el('div', { class: 'brand' }, radarMarkEl(), el('span', { class: 'brand-title', text: 'Token Radar' }), el('span', { class: 'brand-badge', text: `${DATA.model_version} · Empirical Bayes` })),
        el('div', { class: 'mast-right' },
          el('span', { class: 'mast-meta', text: `Snapshot ${DATA.as_of} · ${DATA.total_protocols} scanned · ${DATA.benchmarks.live_comp_count} live DeFi comps` }),
          el('nav', { class: 'view-tabs', 'aria-label': 'Dashboard views' },
            tabBtn('board', `Pre-Token Board (${DATA.board_size})`),
            tabBtn('live', `Live Comps (${DATA.live.length})`),
            tabBtn('sandbox', 'Model Sandbox'),
          ),
        ),
      ),
    );
  }

  function renderHeroAndKpis(filteredRows) {
    const fFdv = filteredRows.reduce((s, r) => s + r.implied_value_usd, 0);
    const fTvl = filteredRows.reduce((s, r) => s + r.tvl_usd, 0);
    const active = hasActiveFilters();
    const floorM = Math.round(DATA.floor_usd / 1e6);
    const kpi = (cls, label, val, sub) => el('div', { class: `kpi ${cls}` },
      el('span', { class: 'kpi-label', text: label }), el('b', { class: 'kpi-value', text: val }), el('span', { class: 'kpi-sub', text: sub }),
    );
    return el('section', { class: 'hero-row' },
      el('div', { class: 'hero-copy' },
        el('span', { class: 'hero-kicker', text: `Pre-Token Launch Intelligence · Floor $${floorM}M + Early Discovery` }),
        el('h1', { text: 'Pre-token protocols ranked by peer-multiple FDV' }),
        el('p', { text: `Covers all ${DATA.watchlist_size} watchlist protocols plus ${DATA.early_size} clean early protocols below $${floorM}M. Multiples are shrunk from ${DATA.benchmarks.live_comp_count} live-token DeFi peers in the sealed snapshot. DefiLlama records no token for these entries (not proof none exists); implied values are model estimates.` }),
      ),
      el('div', { class: 'kpi-grid' },
        kpi('accent', 'Watchlist Covered', `${DATA.watchlist_size} / ${DATA.watchlist_size}`, `100% of >=$${floorM}M floor`),
        kpi('amber', active ? 'Filtered Scope' : 'Scored Universe', active ? `${filteredRows.length} / ${DATA.board_size}` : String(DATA.board_size), active ? `${fmtUsd(fTvl)} filtered TVL` : `${DATA.early_size} early · ${DATA.live_total} live aside`),
        kpi('accent', active ? 'Filtered Implied FDV' : 'Total Implied FDV', fmtUsd(fFdv), `TVL base ${fmtUsd(fTvl)}`),
        kpi('', 'Live Peer Median', `${DATA.benchmarks.global_median.toFixed(2)}x`, `${DATA.benchmarks.live_comp_count} comps · age med ${fmtAge(DATA.benchmarks.median_pretoken_age_days)}`),
      ),
    );
  }

  function renderSignalStrip(allRows) {
    const totals = {};
    allRows.forEach((r) => { (totals[r.sector] ||= { fdv: 0, count: 0 }).fdv += r.implied_value_usd; totals[r.sector].count++; });
    const sectors = Object.keys(totals).sort((a, b) => totals[b].fdv - totals[a].fdv);
    const maxFdv = sectors.length ? totals[sectors[0]].fdv : 1;
    const growing = allRows.filter((r) => r.change_7d != null && r.change_7d > 0).length;
    const multi = allRows.filter((r) => (r.chains || []).length >= 3).length;
    const medYield = allRows.map((r) => r.est_yield_per_1k_usd).sort((a, b) => a - b)[Math.floor(allRows.length / 2)] || 0;
    const floorM = Math.round(DATA.floor_usd / 1e6);

    const chips = [
      ['all', `All (${allRows.length})`],
      ['watchlist', `Watchlist (${DATA.watchlist_size})`],
      ['early', `Early <$${floorM}M (${DATA.early_size})`],
      ['growing', `Growing 7d+ (${growing})`],
      ['multichain', `3+ Chains (${multi})`],
    ];

    return el('section', { class: 'signal-grid' },
      el('div', { class: 'card' },
        el('div', { class: 'card-head' },
          el('span', { class: 'card-title', text: 'Implied FDV by DeFi Sector (click to filter)' }),
          el('span', { class: 'card-hint', text: 'Empirical live-peer MCap/TVL prior' }),
        ),
        el('div', { class: 'sector-bars' }, sectors.map((sec) => {
          const st = totals[sec], b = DATA.benchmarks.sectors[sec];
          const mult = b ? `${b.shrunk_median.toFixed(2)}x` : `${DATA.benchmarks.global_median.toFixed(2)}x`;
          const toggle = () => { state.sector = state.sector === sec ? 'all' : sec; writeHash(); render(); };
          return el('div', {
            class: 'sector-row', 'data-active': state.sector === sec ? 'true' : 'false', role: 'button', tabindex: '0',
            onclick: toggle, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } },
          },
            el('span', { class: 'sector-name', text: sec }),
            el('div', { class: 'sector-track' }, el('div', { class: 'sector-fill', style: `width:${Math.max(4, Math.round((st.fdv / maxFdv) * 100))}%` })),
            el('span', { class: 'sector-stat' }, `${fmtUsd(st.fdv)} `, el('em', { text: `· ${mult}` })),
          );
        })),
      ),
      el('div', { class: 'card' },
        el('div', { class: 'card-head' },
          el('span', { class: 'card-title', text: 'Quick Segments & Signal Pulse' }),
          el('span', { class: 'card-hint', text: `${DATA.excluded_pretoken} wrapped/bridge/CEX excluded` }),
        ),
        el('div', { class: 'pulse-chips' }, chips.map(([id, label]) => el('button', {
          type: 'button', class: 'chip', 'aria-pressed': state.tier === id ? 'true' : 'false', text: label,
          onclick: () => { state.tier = id; writeHash(); render(); },
        }))),
        el('div', { class: 'pulse-metrics' },
          el('div', { class: 'pulse-box' }, el('span', { text: '7d Positive Flow' }), el('b', { text: `${growing} / ${allRows.length}` })),
          el('div', { class: 'pulse-box' }, el('span', { text: 'Multi-Chain 3+' }), el('b', { text: `${Math.round((multi / allRows.length) * 100)}% of board` })),
          el('div', { class: 'pulse-box' }, el('span', { text: 'Med Est. / $1K TVL' }), el('b', { text: `~$${medYield} @ ${cfg.airdrop_alloc_pct}%` })),
        ),
      ),
    );
  }

  function renderControls(allRows, filteredRows) {
    const categories = [...new Set(allRows.map((r) => r.category || 'Other'))].sort();
    const chainCounts = {};
    allRows.forEach((r) => (r.chains || []).forEach((ch) => { chainCounts[ch] = (chainCounts[ch] || 0) + 1; }));
    const chains = Object.keys(chainCounts).sort((a, b) => chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1));

    const search = el('input', { type: 'search', id: 'radar-search', placeholder: 'Search protocol, category, chain, or strategy...', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });

    const catSel = el('select', { id: 'radar-cat', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: `All categories (${categories.length})` }),
      categories.map((c) => el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null })),
    );
    catSel.addEventListener('change', () => { state.category = catSel.value; writeHash(); render(); });

    const chainSel = el('select', { id: 'radar-chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: `All chains (${chains.length})` }),
      chains.map((ch) => el('option', { value: ch, text: `${ch} (${chainCounts[ch]})`, selected: ch === state.chain ? 'selected' : null })),
    );
    chainSel.addEventListener('change', () => { state.chain = chainSel.value; writeHash(); render(); });

    const sortOpts = [['implied', 'Sort: Implied FDV'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7d Flow'], ['mult', 'Sort: Peer Multiple'], ['yield', 'Sort: Est. / $1K TVL'], ['age', 'Sort: Pre-Token Age'], ['name', 'Sort: Name']];
    const sortSel = el('select', { id: 'radar-sort', 'aria-label': 'Sort board' },
      sortOpts.map(([k, l]) => el('option', { value: k, text: l, selected: k === state.sort ? 'selected' : null })),
    );
    sortSel.addEventListener('change', () => { state.sort = sortSel.value; state.dir = state.sort === 'name' ? 1 : -1; writeHash(); render(); });

    return el('div', { class: 'controls' },
      el('div', { class: 'ctrl-search' }, search),
      el('div', { class: 'ctrl-select' }, catSel),
      el('div', { class: 'ctrl-select' }, chainSel),
      el('div', { class: 'ctrl-select' }, sortSel),
      el('div', { class: 'ctrl-meta' },
        el('span', { class: 'active-pill', text: `${filteredRows.length} of ${allRows.length} shown` }),
        hasActiveFilters() ? el('button', { type: 'button', class: 'btn', text: 'Reset filters', onclick: resetFilters }) : null,
      ),
    );
  }

  function sortTh(key, label, isNum) {
    const arrow = state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return el('th', { scope: 'col', class: isNum ? 'num-col' : null },
      el('button', { type: 'button', onclick: () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); } }, label + arrow),
    );
  }

  function renderBoardTable(filteredRows) {
    if (filteredRows.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocols match your active filters' }),
        el('p', { text: 'Try clearing the search query or resetting category, sector, and chain filters.' }),
        el('button', { type: 'button', class: 'btn primary', text: 'Reset all filters', onclick: resetFilters }),
      ));
    }
    const maxFdv = filteredRows.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);
    const mod = isSandboxModified();
    const tbody = el('tbody');

    filteredRows.forEach((r) => {
      const chains = r.chains || [];
      const chainText = chains.length ? chains.slice(0, 2).join(', ') + (chains.length > 2 ? ` +${chains.length - 2}` : '') : 'unlisted chain';
      const flowCls = r.change_7d == null ? 'flow-flat' : r.change_7d >= 0 ? 'flow-pos' : 'flow-neg';
      const barW = Math.max(4, Math.round((r.implied_value_usd / maxFdv) * 100));
      const delta = mod && r.rank_delta !== 0
        ? el('span', { class: r.rank_delta > 0 ? 'delta-up' : 'delta-dn', text: `${r.rank_delta > 0 ? '▲' : '▼'}${Math.abs(r.rank_delta)}` })
        : null;

      tbody.appendChild(el('tr', {
        class: 'clickable', 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: () => openProtocolDetail(r.slug),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProtocolDetail(r.slug); } },
      },
        el('td', null, el('div', { class: 'rank-cell' }, el('span', { class: `rank-dot ${r.tier === 'watchlist' ? 'wl' : 'er'}`, 'aria-hidden': 'true' }), el('span', { text: `#${r.live_rank}` }), delta)),
        el('td', null, el('div', { class: 'proto-cell' },
          el('div', { class: 'proto-top' }, el('span', { class: 'proto-name', text: r.name }), el('span', { class: `tier-tag ${r.tier === 'watchlist' ? 'wl' : 'er'}`, text: r.tier === 'watchlist' ? 'Watchlist' : 'Early' })),
          el('span', { class: 'proto-sub', text: `${r.category || 'Other'} · ${chainText}` }),
        )),
        el('td', { class: 'num-right', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: `num-right ${flowCls}`, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num-right', text: fmtAge(r.age_days) }),
        el('td', { class: 'num-right mult-cell' }, el('span', { text: `${r.peer_multiple.toFixed(2)}x` }), el('small', { text: r.peer_comp_count > 0 ? `${r.peer_comp_count} comp${r.peer_comp_count === 1 ? '' : 's'}` : 'sector prior' })),
        el('td', null, el('div', { class: 'fdv-wrap' },
          el('div', { class: 'fdv-bar', 'aria-hidden': 'true' }, el('i', { style: `width:${barW}%` })),
          el('div', { class: 'fdv-val' }, el('b', { text: fmtUsd(r.implied_value_usd) }), el('small', { text: `~$${r.est_yield_per_1k_usd}/1K TVL` })),
        )),
        el('td', null, el('div', { class: 'plan-cell' },
          el('span', { class: 'plan-pill' }, `${r.strategy_tag} · `, el('b', { text: `$${r.capital_usd} · ${r.hold_days}d` })),
          el('span', { class: 'open-link', text: 'Plan →' }),
        )),
      ));
    });

    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            sortTh('implied', 'Rank', false), sortTh('name', 'Protocol & Chains', false),
            sortTh('tvl', 'TVL', true), sortTh('growth', '7d Flow', true), sortTh('age', 'Age', true),
            sortTh('mult', 'Peer Mult', true), sortTh('implied', 'Implied Launch FDV', true),
            el('th', { scope: 'col', text: 'Farm Strategy (click row)' }),
          )),
          tbody,
        ),
      ),
      el('div', { class: 'table-foot' },
        el('span', { text: 'Click any row to inspect its 5-factor valuation waterfall, live verification check, 5-step farm playbook, and snapshot risk flags.' }),
        el('span', { class: 'num', text: `Est. / $1K TVL assumes illustrative ${cfg.airdrop_alloc_pct}% community launch allocation` }),
      ),
    );
  }

  function renderLiveTable() {
    const tbody = el('tbody');
    DATA.live.forEach((r, idx) => {
      const cls = r.change_7d == null ? 'flow-flat' : r.change_7d >= 0 ? 'flow-pos' : 'flow-neg';
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: String(idx + 1) }),
        el('td', null, el('div', { class: 'proto-cell' },
          el('div', { class: 'proto-top' }, el('span', { class: 'proto-name', text: r.name }), r.symbol ? el('span', { class: 'tier-tag live', text: r.symbol }) : null),
          el('span', { class: 'proto-sub', text: `${r.category || 'Other'} · ${r.sector}` }),
        )),
        el('td', { class: 'num-right', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num-right', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num-right', text: r.mcap_tvl != null ? `${r.mcap_tvl.toFixed(2)}x` : 'n/a' }),
        el('td', { class: `num-right ${cls}`, text: fmtPct(r.change_7d) }),
        el('td', null, el('span', { class: 'tier-tag live', text: 'Already trades (benchmark)' })),
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-foot', style: 'border-top:0;border-bottom:1px solid var(--border);' },
        el('strong', { text: 'Live-Token DeFi Benchmarks — Separated from Pre-Token Board' }),
        el('span', { text: `Top ${DATA.live.length} of ${DATA.benchmarks.live_comp_count} live DeFi comparables anchoring empirical category multiples (winsorized [${DATA.config.ratio_floor}x, ${DATA.config.ratio_cap}x]).` }),
      ),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null,
          el('th', { text: '#' }), el('th', { text: 'Protocol & Ticker' }), el('th', { class: 'num-col', text: 'TVL' }),
          el('th', { class: 'num-col', text: 'Market Cap' }), el('th', { class: 'num-col', text: 'MCap / TVL' }),
          el('th', { class: 'num-col', text: '7d Flow' }), el('th', { text: 'Status' }),
        )),
        tbody,
      )),
    );
  }

  function renderSandboxPanel() {
    const d = DATA.config;
    const slider = (label, val, min, max, step, fmt, hint, onChange) => {
      const inp = el('input', { type: 'range', min, max, step, value: val });
      inp.addEventListener('input', () => { onChange(parseFloat(inp.value)); render(); });
      return el('div', { class: 'slider-box' }, el('div', { class: 'slider-top' }, el('span', { text: label }), el('b', { text: fmt(val) })), inp, el('small', { text: hint }));
    };
    return el('section', { class: 'card' },
      el('div', { class: 'card-head' },
        el('span', { class: 'card-title', text: 'Interactive Model Sandbox — Live Recalculation via computeImpliedValue()' }),
        el('button', { type: 'button', class: 'btn', text: 'Reset empirical defaults', onclick: () => { cfg = { ...d }; sandboxScale = 1; render(); } }),
      ),
      el('p', { style: 'font-size:12px;color:var(--muted);', text: 'Adjust any parameter to stress-test rankings and implied FDVs in real time. Rank deltas (▲/▼) show movement relative to the sealed board.json baseline.' }),
      el('div', { class: 'sandbox-grid' },
        slider('Peer Multiple Scale', sandboxScale, 0.5, 1.5, 0.05, (v) => `${v.toFixed(2)}x`, 'Scales empirical live-comp MCap/TVL', (v) => { sandboxScale = v; }),
        slider('7d Growth Weight', cfg.growth_weight, 0, 0.8, 0.05, (v) => v.toFixed(2), `Default ${d.growth_weight} on clamped 7d flow`, (v) => { cfg.growth_weight = v; }),
        slider('Maturity Span', cfg.maturity_range, 0.1, 0.8, 0.05, (v) => `+${v.toFixed(2)}x`, 'Bonus over 3y pre-token survival', (v) => { cfg.maturity_range = v; }),
        slider('Multi-Chain Bonus', cfg.chain_weight, 0, 0.12, 0.01, (v) => `+${(v * 100).toFixed(0)}%/log2`, 'Cross-chain liquidity reach weight', (v) => { cfg.chain_weight = v; }),
        slider('Est. Community Alloc', cfg.airdrop_alloc_pct, 3, 15, 1, (v) => `${v}% FDV`, 'Illustrative farmer yield / $1K TVL', (v) => { cfg.airdrop_alloc_pct = v; }),
      ),
    );
  }

  function renderMethodologyCard() {
    const sectors = Object.keys(DATA.benchmarks.sectors).sort((a, b) => DATA.benchmarks.sectors[b].shrunk_median - DATA.benchmarks.sectors[a].shrunk_median);
    return el('section', { class: 'method-grid' },
      el('div', { class: 'card' },
        el('div', { class: 'card-head' }, el('span', { class: 'card-title', text: `Valuation Model & Shrinkage Architecture (${DATA.model_version})` }), el('span', { class: 'card-hint', text: 'Zero hardcoded protocol names' })),
        el('div', { class: 'formula-box' },
          el('div', null, el('em', { text: 'Implied_FDV' }), ' = round( TVL × PeerMult(cat) × GrowthMult(7d) × MaturityMult(age) × ChainMult(chains) )'),
          el('div', null, el('em', { text: 'PeerMult(cat)' }), ` = ( n_cat × med_cat + ${DATA.config.category_prior_k} × SectorPrior ) / ( n_cat + ${DATA.config.category_prior_k} )`),
          el('div', null, el('em', { text: 'GrowthMult' }), ` = 1 + clamp(change_7d, ${cfg.growth_floor}%, +${cfg.growth_cap}%) × ${cfg.growth_weight.toFixed(2)}   |   `, el('em', { text: 'MaturityMult' }), ` = ${cfg.maturity_floor} + min(age, 1095d)/1095d × ${cfg.maturity_range.toFixed(2)}`),
          el('div', null, el('em', { text: 'ChainMult' }), ` = 1 + ${cfg.chain_weight.toFixed(2)} × min(log2(chains), ${cfg.chain_log_cap})`),
        ),
        el('p', { style: 'font-size:11.5px;color:var(--muted);line-height:1.42;', text: `Every multiple is derived from the ${DATA.benchmarks.live_comp_count} live-token DeFi protocols inside the sealed snapshot (excluding CEXs, bridges, and wrapped/liquid-staking products). Unlisted launch dates default to the snapshot pre-token median (${DATA.benchmarks.median_pretoken_age_days}d).` }),
      ),
      el('div', { class: 'card' },
        el('div', { class: 'card-head' }, el('span', { class: 'card-title', text: 'Empirical Macro-Sector Peer Priors' }), el('span', { class: 'card-hint', text: `Global live med ${DATA.benchmarks.global_median.toFixed(2)}x` })),
        el('table', { class: 'bench-mini' },
          el('thead', null, el('tr', null, el('th', { text: 'Sector' }), el('th', { class: 'num-col', text: 'Live n' }), el('th', { class: 'num-col', text: 'Raw Med' }), el('th', { class: 'num-col', text: 'Shrunk Prior' }))),
          el('tbody', null, sectors.map((sec) => {
            const b = DATA.benchmarks.sectors[sec];
            return el('tr', null, el('td', { text: sec }), el('td', { class: 'num-right', text: String(b.live_count) }), el('td', { class: 'num-right', text: `${b.raw_median.toFixed(2)}x` }), el('td', { class: 'num-right', style: 'font-weight:700;color:var(--emerald);', text: `${b.shrunk_median.toFixed(2)}x` }));
          })),
        ),
      ),
    );
  }

  // --- Protocol Detail Slide-Over ---
  const dialog = el('dialog', { class: 'detail', id: 'protocol-detail', 'aria-labelledby': 'detail-proto-title' });
  dialog.addEventListener('close', () => {
    if (state.selected !== null) {
      state.selected = null; writeHash();
      const prev = root.querySelector('tr[data-selected="true"]');
      if (prev) prev.setAttribute('data-selected', 'false');
    }
  });

  function openProtocolDetail(slug) {
    const row = evaluateBoardRows().find((r) => r.slug === slug);
    if (!row) return;
    state.selected = slug; writeHash();

    const baseRow = DATA.rows.find((r) => r.slug === slug);
    const verified = computeImpliedValue(baseRow, DATA.config, 1.0);
    const matches = verified.implied_value_usd === baseRow.implied_value_usd;
    const plan = buildFarmPlan(row);
    const chains = row.chains || [];

    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('div', { class: 'detail-kicker' },
          el('span', { class: `tier-tag ${row.tier === 'watchlist' ? 'wl' : 'er'}`, text: row.tier === 'watchlist' ? 'Watchlist Floor' : 'Early Discovery' }),
          el('span', { text: `Rank #${row.live_rank} of ${DATA.board_size} · ${row.category || 'Other'} (${row.sector})` }),
        ),
        el('h2', { id: 'detail-proto-title', tabindex: '-1', text: row.name }),
        el('div', { class: 'chain-list' },
          chains.slice(0, 8).map((ch) => el('span', { class: 'chain-pill', text: ch })),
          chains.length > 8 ? el('span', { class: 'chain-pill', text: `+${chains.length - 8} more` }) : null,
        ),
      ),
      el('button', { type: 'button', class: 'btn', text: 'Close ✕', 'aria-label': 'Close protocol detail', onclick: () => dialog.close() }),
    ));

    dialog.appendChild(el('section', { class: 'detail-block' },
      el('h3', null, el('span', { text: 'Implied Launch Valuation Breakdown' }), el('span', { class: 'card-hint', text: DATA.model_version })),
      el('div', { class: 'val-hero' },
        el('div', { class: 'val-stat main' }, el('span', { text: 'Implied Launch FDV' }), el('b', { text: fmtUsd(row.implied_value_usd) }), el('small', { text: `Band ${fmtUsd(row.low_usd)} – ${fmtUsd(row.high_usd)}` })),
        el('div', { class: 'val-stat' }, el('span', { text: 'Est. Community Pool' }), el('b', { text: fmtUsd(row.est_airdrop_pool_usd) }), el('small', { text: `Illustrative ${cfg.airdrop_alloc_pct}% of FDV` })),
        el('div', { class: 'val-stat' }, el('span', { text: 'Est. Yield / $1K TVL' }), el('b', { text: `~$${row.est_yield_per_1k_usd}` }), el('small', { text: `Pro-rata on ${fmtUsd(row.tvl_usd)} TVL` })),
      ),
      el('div', { class: 'eq-grid' },
        el('div', { class: 'eq-cell' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) }), el('small', { text: 'snapshot' })),
        el('div', { class: 'eq-cell' }, el('span', { text: 'Peer Mult' }), el('b', { text: `×${row.peer_multiple.toFixed(2)}` }), el('small', { text: `${row.peer_comp_count} live comp${row.peer_comp_count === 1 ? '' : 's'}` })),
        el('div', { class: 'eq-cell' }, el('span', { text: '7d Flow' }), el('b', { text: `×${row.growth_multiplier.toFixed(2)}` }), el('small', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'eq-cell' }, el('span', { text: 'Maturity' }), el('b', { text: `×${row.maturity_multiplier.toFixed(2)}` }), el('small', { text: fmtAge(row.age_days) })),
        el('div', { class: 'eq-cell' }, el('span', { text: 'Chains' }), el('b', { text: `×${row.chain_multiplier.toFixed(2)}` }), el('small', { text: `${chains.length} active` })),
      ),
      el('div', { class: 'verify-line', text: `${matches ? '✓ Verified in-browser by computeImpliedValue(): ' : '⚠ Drift detected: '}${fmtUsd(verified.implied_value_usd)} matches sealed board.json exactly` }),
    ));

    dialog.appendChild(el('section', { class: 'detail-block' },
      el('h3', null, el('span', { text: 'Actionable Farm Playbook (5 Steps)' }), el('span', { class: 'card-hint', text: row.strategy_tag })),
      el('div', { class: 'farm-strip' },
        el('div', { class: 'farm-kv' }, el('span', { text: 'Suggested Capital' }), el('b', { text: `$${plan.capital} (+$${plan.splitCap})` })),
        el('div', { class: 'farm-kv' }, el('span', { text: 'Est. Total Gas' }), el('b', { text: `~$${plan.estGas}` })),
        el('div', { class: 'farm-kv' }, el('span', { text: 'Hold Window' }), el('b', { text: `${plan.hold} days` })),
        el('div', { class: 'farm-kv' }, el('span', { text: 'Primary Venue' }), el('b', { text: chains[0] || 'Main chain' })),
      ),
      el('ol', { class: 'step-list' }, plan.steps.map((st, idx) => el('li', { class: 'step-item' },
        el('div', { class: 'step-top' }, el('span', { class: 'step-phase', text: `${idx + 1} · ${st.phase}` }), el('span', { class: 'step-action', text: st.action })),
        el('div', { class: 'step-meta' }, el('span', null, el('strong', { text: 'Cost: ' }), st.cost), el('span', null, el('strong', { text: 'Time: ' }), st.time)),
      ))),
    ));

    dialog.appendChild(el('section', { class: 'detail-block' },
      el('h3', null, el('span', { text: 'Snapshot Risk Factors & Caveat' })),
      el('ul', { class: 'risk-list' }, (row.risk_flags || []).map((flag) => el('li', { text: `• ${flag}` }))),
      el('p', { class: 'caveat', text: `DefiLlama records no token for ${row.name} as of ${DATA.as_of}; that is not proof no token exists or will launch. Implied value is a peer-multiple model estimate, not investment advice.` }),
    ));

    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
    const titleEl = dialog.querySelector('#detail-proto-title');
    if (titleEl) titleEl.focus({ preventScroll: true });
  }

  function render() {
    const allRows = evaluateBoardRows();
    const filteredRows = filterAndSortRows(allRows);
    root.textContent = '';
    root.appendChild(renderMasthead());

    const shell = el('main', { class: 'shell' });
    shell.appendChild(renderHeroAndKpis(filteredRows));
    if (state.tab === 'live') {
      shell.appendChild(renderLiveTable());
      shell.appendChild(renderMethodologyCard());
    } else {
      shell.appendChild(state.tab === 'sandbox' ? renderSandboxPanel() : renderSignalStrip(allRows));
      shell.appendChild(renderControls(allRows, filteredRows));
      shell.appendChild(renderBoardTable(filteredRows));
      shell.appendChild(renderMethodologyCard());
    }
    root.appendChild(shell);
    if (!dialog.isConnected) root.appendChild(dialog);
    root.setAttribute('aria-busy', 'false');
    if (state.selected) openProtocolDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
