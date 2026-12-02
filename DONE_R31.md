# R3.1 封堵报告 (`DONE_R31.md`)：封堵 avETH 类包装资产漏网

已完成 R3.1 小修与全量回归，**未提交（未 `git commit`、未 `submit`）**，交回验收。

---

## 1. 新规则与原文依据

### 1.1 Snapshot README 原文核对 (`token-radar-01-kit/input/README.md` L38–41)
原文对 `watchlist` 的包装/质押/跨链排除口径如下：
> - is not a wrapped, staked or bridged product of another protocol: DefiLlama records no parent protocol (`parentProtocol`) for it, its `category` is not `Bridge`, `Canonical Bridge`, `Liquid Staking`, `Liquid Restaking`, `Restaked BTC` or `CEX`, and its `name` carries no whole word `wrapped`, `staked` or `staking` in any case and does not begin with an exchange's name (`Binance`, `Coinbase`, `Bybit`, `Kraken`, `Bitget`, `OKX`, `Bitfinex`, `Gemini`).
> - A wrapped or staked product of a token that already trades is not a token that does not exist yet: WBTC is Bitcoin on Ethereum, Binance staked ETH is ETH in Binance's staking product, and neither is a protocol still waiting on a launch of its own. `parentProtocol` is not one of the ten fields this file carries...

**漏网根因**：
- 现有 `NOISE_PATTERNS` 已完整落实 README 原文的全部显式条件（category、exchange prefix、whole-word `wrapped/staked/staking/restaking`、versioned suffix，以及 `tvl_usd >= floor_usd` 推断高于 $50M 门槛的 `parentProtocol`）。
- 由于 `snapshot.json` 不含 `parentProtocol` 字段，低于 `$50M` 门槛、category 为 `Onchain Capital Allocator` / `Yield Aggregator` 且使用**派生代币符号构词**（如 `avETH`、`ftUSD`）而非英文整词 `wrapped/staked` 的包装资产会漏过过滤（其高于 `$50M` 的同母协议兄弟 `Avant avUSD` `$94.6M` 已被 `above-floor parentProtocol` 拦截，而 `$23.9M` 的 `Avant avETH` 漏网）。

### 1.2 新增通用构词规则（零硬编码名称/前缀枚举）
在 `work/lib/model.ts` 与 `work/dashboard/app.js` 同步新增：
- **`NOISE_PATTERNS.WRAPPED_TICKER_NAME`**: `/\b[a-z]{1,6}(ETH|BTC|USD[A-Z]?)\b/`
- **`classifyNoise()` 规则输出**: `{ bucket: 'Wrapped & Staked', rule: 'wrapped-ticker-pattern' }`
- **判据（已写入 `classifyNoise()` 上方注释）**：
  `// Applies snapshot README watchlist rules plus a morphological wrapped-ticker rule (lowercase 1-6 char prefix + uppercase ETH/BTC/USD[A-Z]?); never touches implied value.`
  即**严格大小写构词模式**：1–6 位小写协议前缀紧贴全大写基础资产底层符号（`ETH`、`BTC`、`USD` 或 4 字母 `USD*` 如 `USDT`/`USDC`），覆盖 `avETH`、`wETH`、`stETH`、`cbETH`、`rETH`、`ezETH`、`weETH`、`sfrxETH`、`sBTC`、`bgBTC`、`xBTC`、`tzBTC`、`avUSD`、`thUSD`、`ftUSD` 等所有包装/生息/质押派生读数，不枚举任何协议名或前缀名单。

---

## 2. 改动前后统计与硬线核对

### 2.1 数量变化
| 指标 | R3（改动前） | R3.1（改动后） | 变化 |
|---|---:|---:|---|
| 主榜行数 (`board.json`) | **171** (`40` WL + `131` early) | **169** (`40` WL + `129` early) | **-2** |
| 隔离总数 (`quarantined`) | **171** | **173** | **+2** |
| Watchlist 覆盖 | `40 / 40` (100%) | **`40 / 40` (100%)** | 不变 |
| Live Comps | `88` | `88` | 不变 |
| Other Traded | `328` | `328` | 不变 |
| 全宇宙对账 (`758/758`) | `171+171+88+328 = 758` | **`169+173+88+328 = 758`** | exact |

**隔离桶分布变化**：
- `Wrapped & Staked`: `50 → 54`（`+2` 新从主榜移入 + `+2` 从 `Parent Sub-Product` 归入更准确的 `Wrapped & Staked`）
  - **新移入隔离区（2 条）**：
    1. `avant-aveth`（原主榜 `#111`，`Avant avETH`，`Onchain Capital Allocator`，`$23.89M`）→ `Wrapped & Staked` (`wrapped-ticker-pattern`)
    2. `flying-tulip-ftusd`（原主榜 `#169`，`Flying Tulip ftUSD`，`Yield Aggregator`，`$5.69M`；注：同母协议 `Flying Tulip Lend` 在 snapshot 中已发行 live token `symbol=FT, gecko_id=flying-tulip, mcap=$51.7M`）→ `Wrapped & Staked` (`wrapped-ticker-pattern`)
  - **隔离区内桶迁移（2 条，始终处于隔离区）**：
    1. `avant-avusd`（`Avant avUSD`，`$94.6M`）：`Parent Sub-Product` → `Wrapped & Staked` (`wrapped-ticker-pattern`)，与 `Avant avETH` 归属一致
    2. `theo-network-thusd`（`Theo Network thUSD`，`$138.6M`）：`Parent Sub-Product` → `Wrapped & Staked` (`wrapped-ticker-pattern`)
- `CEX & Custodial`: `52 → 52`
- `Bridge & Wrapper`: `39 → 39`
- `Parent Sub-Product`: `19 → 17`
- `Versioned Pool`: `11 → 11`

### 2.2 逐条硬线核对
- **`avant-aveth` 进隔离区**：PASS（`inBoard=false`, `inQuarantine=true`, `bucket=Wrapped & Staked`, `rule=wrapped-ticker-pattern`）
- **核心隔离资产未漏**：
  - `WBTC` (`wbtc`): 仍在隔离区 `#4` (`Bridge & Wrapper`, `category:Bridge`, `$7.91B`) — PASS
  - `Binance staked ETH` (`binance-staked-eth`): 仍在隔离区 `#5` (`CEX & Custodial`, `exchange-prefix`, `$7.45B`) — PASS
  - `USDT0` (`usdt0`): 仍在隔离区 `#12` (`Bridge & Wrapper`, `category:Bridge`, `$3.57B`) — PASS
- **头部真 pre-token 协议零误伤（全部稳居主榜 Top 5）**：
  - `#1 Steakhouse Financial` (`steakhouse-financial`, `$2.75B` TVL, `$829,846,844` FDV) — PASS
  - `#2 Gauntlet` (`gauntlet`, `$1.58B` TVL, `$497,733,365` FDV) — PASS
  - `#3 Veda` (`veda`, `$1.56B` TVL, `$274,553,826` FDV) — PASS
  - `#4 USDD` (`usdd`, `$1.06B` TVL, `$170,050,230` FDV) — PASS
  - `#5 Nonce Capital` (`nonce-capital`, `$513.8M` TVL, `$102,862,788` FDV) — PASS
- **Watchlist 覆盖**：`40/40`（`WRAPPED_TICKER_NAME` 对全部 40 个 watchlist 协议命中数 = **0**，对 Top 25 命中数 = **0**）— PASS

---

## 3. 主榜全表扫描（171 → 169 行）方法与结论

### 3.1 扫描方法
对原 171 行主榜执行 6 类自动化全表扫描 + 人工逐项复核：
1. **底层资产包装构词**：`/\b[a-z]{1,6}(ETH|BTC|USD[A-Z]?)\b/`
2. **广义小写前缀+大写符号**：`/\b[a-z]{1,6}[A-Z]{2,5}\b/`
3. **全大写带底层资产后缀**：`/\b[A-Z]{1,4}(ETH|BTC|USD[A-Z]?)\b/`
4. **包装/质押/跨链关键词**（扫描 `name`、`slug`、`category`）：`/(wrap|stak|bridge|peg|synth|lst|lrt)/i`
5. **版本后缀形态**：`/v\d/i`、`\d+\.\d+`
6. **同前缀母/兄弟协议交叉比对**：比对 `snapshot.json` 全部 758 条记录中共享首段 slug 的兄弟协议（查是否已有 live token 或被 watchlist 排除）。

### 3.2 全部 11 条候选行逐项审查结论
| 原排名 | Tier | Slug | Name | Category | 触发启发式 | 处置与理由 |
|---:|---|---|---|---|---|---|
| `#111` | Early | `avant-aveth` | Avant avETH | Onchain Capital Allocator | `WRAPPED_TICKER_BASE` | **移入隔离区**（ETH 包装/生息派生资产，兄弟 `Avant avUSD` 已隔离） |
| `#169` | Early | `flying-tulip-ftusd` | Flying Tulip ftUSD | Yield Aggregator | `WRAPPED_TICKER_BASE` | **移入隔离区**（USD 包装收据代币，同协议 `Flying Tulip Lend` 已有 live token `FT`） |
| `#6` | WL | `bittensor-dtao` | Bittensor dTAO | Dexs | `CAMEL_TICKER` | **保留主榜**（官方 Watchlist 40 成员；`dTAO` 非 ETH/BTC/USD 包装） |
| `#24` | WL | `b14g` | b14g | Restaking | `KEYWORD` | **保留主榜**（官方 Watchlist 40 成员） |
| `#31` | WL | `saturn` | Saturn | Stablecoin Wrapper | `KEYWORD` | **保留主榜**（官方 Watchlist 40 成员） |
| `#45` | WL | `reti-pooling` | Reti Pooling | Staking Pool | `KEYWORD` | **保留主榜**（官方 Watchlist 40 成员） |
| `#37` | Early | `aegis-yusd` | Aegis YUSD | Basis Trading | `ALLCAPS_BASE` | **保留主榜**（独立 pre-token 基差协议，全大写 `YUSD` 类似 Watchlist `USDD`，无母协议） |
| `#86` | Early | `theo-network-thbill` | Theo Network thBill | RWA | `ASSET_SUFFIX` | **保留主榜**（代客国债 RWA 基金 `thBill`，非已交易主流加密资产包装；其 USD 包装兄弟 `Theo Network thUSD` 已在隔离区） |
| `#93` | Early | `sygnum-fiusd-liquidity-fund` | Sygnum FIUSD Liquidity Fund | RWA | `ALLCAPS_BASE` | **保留主榜**（机构 RWA 流动性基金，非加密包装代币） |
| `#166` | Early | `aftermath-aflp` | Aftermath afLP | Yield | `CAMEL_TICKER` | **保留主榜**（Sui 流动性池指数收据 `afLP`，非单一已交易底层资产包装，snapshot 中无其他 Aftermath 项；不将 `LP` 纳入底层资产以免规则泛化） |
| `#77` | Early | `communityv3` | CommunityV3 | Dexs | `VERSION_LIKE` | **保留主榜**（README 原文版本正则要求前置空格 `\s(V\d+...)`，且非包装资产） |

**全表扫描结论**：剩余 **169 行主榜无其他 ETH/BTC/USD 类包装资产漏网**，`early_board_noise = 0`，`top25_noise = 0`。

---

## 4. 估值模型未改动核对（`implied_value_usd` 透明说明）

- **估值代码改动量**：`derivePeerBenchmarks()`、`computeImpliedValue()`、`DEFAULT_CONFIG`、`assessConfidence()` **0 行改动**（仅修改 `NOISE_PATTERNS` 与 `classifyNoise()`）。
- **逐行 `implied_value_usd` 比对（相对 R3 `board.json`）**：
  - **163 / 169** 条（全部具备 `listed_at` 的协议）：**逐美元 100% 完全一致（diff = 0）**。
  - **6 / 169** 条（`listed_at === null`：`lightning-network`、`noble`、`plasma-one`、`set-protocol`、`abstract`、`kava-mint`）：因未改动的 `derivePeerBenchmarks()` 动态以主榜 pre-token 集合中位上线天数插补缺失 `listed_at`，移出 `avant-aveth`（`386d`）与 `flying-tulip-ftusd`（`201d`）后，clean pre-token 样本中位龄自然从 `407d` 更新为 `414d`，导致该 6 条记录的 maturity 因子自然联动 `+0.343%`（**0 排名变动**，且避免为冻结 `407` 而向估值模型硬编码魔数）。
  - `backtestHoldout()` LOO 仍为 `×4.71` (`4.7080`)、bias `1.00×` (`1.0016`)、**`3/3` terms improve**。

---

## 5. 回归验证与新截图结果

### 5.1 全量 Gate 与确定性校验
```text
[PASS] dashboard_files      app.js=50735B, index.html=472B, theme.css=12838B | sum=64045 B, http(s)=0
[PASS] board_file           169 rows, 482025 B, boardIssue=null, sha256=e4cd971e707364b1...
[PASS] sorted_by_value      ranks 1..169, $829,846,844 down to $669,541
[PASS] coverage             40/40 watchlist slugs (100%)
[PASS] farm_steps           5..5 steps/row, lengths 225..366 chars
[PASS] screenshots          1-board.png (1440x900, 110.0 KiB), 2-detail.png (1440x900, 118.6 KiB), 3-filtered.png (1440x900, 101.3 KiB), 4-ledger.png (1440x900, 72.1 KiB) | total=402.1 KiB
[PASS] dossier_matches      recomputed_eq=true, total=614751 B (600.3 KiB <= 1536 KiB), text=64315/65536 B (<= 64800), truncated=false
[PASS] determinism          2 clean runs + work/out byte-identical across all 10 files (dossier sha256=44d42b6587845e7c...)
[PASS] vendor_integrity     vendor/makefun-board.ts matches kit=true
[PASS] quarantine_hardline  quarantined=173, verified=173/173, top25_noise=0, early_board_noise=0, mustQ=true, mustBoard=true
[PASS] protected_ids        12/12 protected identifiers present in app.js (missing=0)
[PASS] accounted_758        169 + 173 + 88 + 328 = 758
OVERALL: ALL PASS
```

- **CLI 离线校验**：`MAKEFUN_OFFLINE=1 node token-radar-01-kit/cli/makefun.mjs check --kit token-radar-01-kit --repo work --worktree` → 4 passed（`competition_open`、`snapshot`、`license_osi`、`entrypoint`），仅 `transcripts_present` 待提交打包时提供。
- **浏览器实测（Chromium 1440×900）**：
  - `Console exceptions: []`（全 4 视图 + 4 条 Ledger 通道 + Model Sandbox 零报错）
  - 自检条 **`6/6 ✓`**，数字已自动更新为 **`169/169`**（`40` watchlist + `129` below floor）、**`AUDIT_MATCHES = 169/169`**、**`QUARANTINE_VERIFIED = 173/173`**
- **4 张重拍截图目视核验（PNG 256 色量化，总计 `402.1 KiB`）**：
  1. `work/screenshots/1-board.png` (`110.0 KiB`): 封面显示 `169/169`、`173` quarantined、6/6 绿 `✓` 自检条、Top 11 完整行清晰可见。
  2. `work/screenshots/2-detail.png` (`118.6 KiB`): `Bittensor dTAO` 详情抽屉，两条绿色校验栏 (`derivePeerBenchmarks()+computeImpliedValue()` & `backtestHoldout()`) 均 `✓`。
  3. `work/screenshots/3-filtered.png` (`101.3 KiB`): `Lending` 筛选 (`14 / 169`, `$66.4M` FDV)，6/6 绿 `✓`；`Native Credit Pool` 现为 `#111`。
  4. `work/screenshots/4-ledger.png` (`72.1 KiB`): 顶部 LOO 消融表 (`✓ matches data.js · 3/3 terms improve`) + 下方 `Quarantined (173)` 默认通道 (`✓ 173/173 quarantined verified by classifyNoise()`)，**`#4 WBTC`、`#5 Binance staked ETH`、`#12 USDT0`** 全部清晰可见。
- **12 个受保护标识符**：12/12 完整保留，无改名。
