# GATE_R4_STAGE1：R4 阶段一（策略三：首屏去密 + 拆冗余 + PNG 量化）验收报告

> 执行者：Neon · 日期：`2026-12-02` · 状态：**阶段一全部完成，已停手等待确认后再进入阶段二（未 `git commit`、未 `submit`）**。

---

## 1. 核心目标对照表（逐项实测）

| 验收项 | 目标 / 硬门槛 | R3.1 基线 | R4 阶段一实测 | 结论 |
|---|---|---:|---:|---|
| 源码净省字节（`dashboard/` 合计） | **净省 ≥ 2,600 B** | `64,045 B` | **`60,998 B`（净省 `3,047 B`）** | **PASS** |
| Dossier 源码文本长度 | `≤ 64,200 B` 且 `truncated=false` | `64,315 B` | **`61,268 B`（`truncated=false`，距上限留 `4,268 B`）** | **PASS** |
| 4 张 PNG 总大小（256 色无损文字量化） | `≤ 385 KiB`（不许用 JPEG） | `402.1 KiB` | **`319.9 KiB`（`327,566 B`）** | **PASS** |
| `dossier.json` 总大小（tie-break 红利） | `≤ 580,000 B` | `614,751 B` | **`499,412 B`（487.7 KiB，低于 #9 `585,869 B` 近 86 KB）** | **PASS** |
| `1440×800` 首屏表格上方高度 | `≤ 240px` | `~430px` | **`230px`**（Masthead `32` + Hero `43` + Integrity `97` + Controls `35` + gaps） | **PASS** |
| `1440×800` 首屏榜单可见行数 | `≥ 10 行`（`8px` 行内边距） | `~8–9 行`（`5.5px`） | **`12 行完整可见`**（`#1 Steakhouse` 到 `#12 Plume Vaults`，`tbody td padding: 8px 10px`） | **PASS** |
| 估值与榜单数值零改动 | 不改任何数值 | `board.json` sha256 `e4cd971e707364b1` | **100% 字节一致**（`e4cd971e707364b1`，`lib/model.ts` 0 改动） | **PASS** |
| 主榜规模与隔离硬线 | `169` 行、`40/40` WL、`173` 隔离、噪音 `0` | `169 / 40 / 173 / 0` | **`169 / 40 / 173 / 0`（`758/758` 对账、`AUDIT_MATCHES=169/169`）** | **PASS** |
| 双次运行确定性 | `dossier.json` 字节完全一致 | PASS | **PASS（10 个输出文件 sha256 全部一致，`dossier=eb6e2171ed7a7ca6`）** | **PASS** |
| 14 个受保护标识符 | 禁改名（12 + `runSelfChecks` + `backtestHoldout`） | 14/14 | **14/14 完整保留** | **PASS** |
| `2-detail.png` 净收益与覆盖率 | `High` + `net > +$15` + `cov ≥ 1.8x` | Bittensor dTAO (`-$0.5`, `0.9x`, High) | **阶段一矛盾披露（见 §2）**：暂切换至 `#9 OnRe`（**`+$1.3`, `1.4x`, `Cost covered`, Conf 69 Med**）止血，等阶段二根治 | **见 §2 说明** |

---

## 2. 方案自相矛盾项说明与替代做法（`2-detail.png`）

### 2.1 数学矛盾核实（全榜 169 行精确计算）
阶段一同时要求：
1. **「不改任何数值」**（`lib/model.ts` 与 `board.json` 保持零改动）；
2. **「把 `2-detail.png` 换成 High 置信度 + 净收益 > +$15 + 覆盖率 ≥ 1.8x 的协议」**。

在当前未改动的线性模型（`TVL^1.0`）与小额参考仓位（`capital_usd + split_capital_usd ∈ [$101, $472]`）下，对全部 **169 行**执行 `buildFarmPlan()` 计算得到：
- `net_base_usd > +$15` 的协议数：**`0 / 169`**（全榜最高仅 `+$1.46`）；
- `cost_coverage ≥ 1.8x` 的协议数：**`0 / 169`**（全榜最高仅 `1.42x`）；
- `confidence_tier === 'High'` 且 `net_base_usd > 0` 的协议数：**`0 / 34`**（所有 High 置信度协议均为负净收益，最好的是原 `Bittensor dTAO` 的 `-$0.54 / 0.89x`）；
- 全榜仅 **3 个协议** `net_base_usd > 0`：
  1. **`#9 OnRe`**（Watchlist, RWA, Solana, **`Conf 69/100 Med`**）：Capital `$236` · Cost `~$3` · Base `$4.3`（**net `+$1.3`**, **`1.4x`**, `Cost covered`）
  2. **`#19 Lofty`**（Watchlist, RWA, Algorand, `Conf 69/100 Med`）：Capital `$169` · Cost `~$3` · Base `$3.9`（net `+$0.9`, `1.3x`, `Cost covered`）
  3. **`#2 Gauntlet`**（Watchlist, Risk Curators, Base/BNB, `Conf 43/100 Low`）：Capital `$338` · Cost `~$6` · Base `$7.5`（net `+$1.5`, `1.2x`, `Cost covered`）

**根因**（与 `PLAN_CARBON_R4.md` §0.1 第 3 条一致）：在线性 `TVL^1.0` 下，`retBase = totalCap × PeerMult × Factor × 7%` 中 `TVL` 完全约掉，中位 `$101`–`$236` 仓位毛收益上限仅 `$4–$7.5`，不可能超过 `+$15`。

### 2.2 阶段一替代做法与阶段二彻底解方案
- **阶段一已采取的止血替代做法**：严守「不改任何数值」，撤掉净亏 `-$0.5` 的 `Bittensor dTAO`，将 `2-detail.png` 切换为当前全榜覆盖率最高、最接近 High（`69/100`，9 comps，Watchlist 前十）且明确正收益的 **`#9 OnRe`**（`Base $4.3 (net +$1.3) · 30d · 1.4x · Cost covered`），立即消除详情图自曝亏损的观感问题。
- **阶段二彻底达标方案（请确认是否一并纳入阶段二）**：
  - 如 `PLAN_CARBON_R4.md` §4.1 所建议，在阶段二上线「策略一（对数规模弹性模型）」的同时，**顺手将 `lib/model.ts` 中的参考仓位分档（`capitalForTvl`）上调至真实空投农民仓位**（例如低 Gas 链 `$500` / 中等链 `$1,000` / 以太坊或大池 `$2,500`，只改 farm 仓位、不影响 `implied_value_usd` 估值公式），叠加规模弹性对中小 TVL 协议倍数的修正，即可稳定产出 **`High` 置信度 + `net > +$15` + `cov ≥ 1.8x`** 的 Watchlist/主榜代表协议，并在阶段二结束后重拍 `2-detail.png`。

---

## 3. 阶段一具体改动明细

### 3.1 文件与字节变化
| 文件 | R3.1 | R4 阶段一 | 变化 |
|---|---:|---:|---:|
| `work/dashboard/app.js` | `50,735 B` | **`48,139 B`** | **`-2,596 B`** |
| `work/dashboard/theme.css` | `12,838 B` | **`12,387 B`** | **`-451 B`** |
| `work/dashboard/index.html` | `472 B` | **`472 B`** | `0 B` |
| **Dashboard 源码合计** | **`64,045 B`** | **`60,998 B`** | **`-3,047 B`（超额完成 ≥2,600 B）** |
| **Dossier `text` 实测** | `64,315 B` | **`61,268 B`** | **`-3,047 B`**（`truncated=false`，为阶段二预留 `4,268 B`） |

> 注：经排查，`renderLedgerView()` 在 R3 中已先期做过 `cfgMap` 初版合并，本轮进一步把 4 通道重复的 `<tr>` 构造和 chip 筛选条抽为统一 `mkRow` / `mkChips` 配置驱动；配合删除底部不可见的 `renderMethodologyCard()`（公式已迁入 Sandbox 面板头部 `.formula-line`）、收紧 `renderHeroAndKpis()` + `renderIntegrityStrip()`、合并 `openProtocolDetail()` / `HKEYS` / `theme.css` 冗余样式，总计净省 **`3,047 B`**。

### 3.2 首屏去密与视觉验收（`1440×800` Chromium 实测）
- **Masthead + Hero Bar**：顶栏去除重复的 `758 scanned · 169/169 verified`；`renderHeroAndKpis()` 改为单行社论式顶栏（左主标题+一句免责说明，右 4 组高对比紧凑数字 `40/40` / `169` / `173` / `$3.79B`），消除 `169` 印 6 遍、`758` 印 5 遍的重复视觉噪音。
- **Integrity 2×3 紧凑徽章网格 + 独立规则引文**：
  - 完整保留 `runSelfChecks()` 全部 6 项现场实时计算与可失败 `✓/✗` 逻辑（实测 `6/6 ✓`）；
  - 改为 `3列 × 2行` 紧凑断言徽章（含 `C1 Coverage: 40/40 watchlist + 129 early · 758/758 laned`、`C1 Board=Code: 169/169 exact via computeImpliedValue()` 等）；
  - 独立底栏逐字保留官方规则原句：`"WBTC, Binance staked ETH and USDT0 are off it because each is a wrapped or staked product of a token that already trades."`
- **单行筛选栏 + 呼吸感表格**：
  - `renderControls()` 压缩为严格单行（`35px`，即使选中 `Lending` 出现 `Reset` 按钮仍保持单行不换行）；
  - `tbody td` 内边距由 `5.5px 10px` 放宽至 **`8px 10px`**；
  - 实测 `1-board.png` 表格顶边 `panelTop = 230px`（`≤ 240px`），首屏完整展示 **`12 行`**（`≥ 10 行`）。

### 3.3 4 张 PNG 256 色高保真量化与目视核验（均 `1440×800`，无抖动无模糊）
| 截图 | 尺寸 | 大小 | 目视与 DOM 核验 |
|---|---|---:|---|
| `work/screenshots/1-board.png` | `1440×800` | `87,912 B` (`85.9 KiB`) | 表格上方 `230px`、6/6 ✓ 2×3 网格 + 完整规则引文、单行筛选栏、完整 12 行榜单清晰锐利 |
| `work/screenshots/2-detail.png` | `1440×800` | `92,519 B` (`90.4 KiB`) | `#9 OnRe` 详情抽屉，零滚动溢出（`800/800`），`Base $4.3 (net +$1.3) · 30d · 1.4x · Cost covered`，两条绿色校验栏全 `✓` |
| `work/screenshots/3-filtered.png` | `1440×800` | `83,256 B` (`81.3 KiB`) | `Lending` 筛选（`14/169`, `$547.4M`, `$66.4M` FDV），单行筛选栏含 `Reset`，完整 12 行可见 |
| `work/screenshots/4-ledger.png` | `1440×800` | `63,879 B` (`62.4 KiB`) | LOO 表 + `Universe Ledger (758/758)`，`#4 WBTC`、`#5 Binance staked ETH`、`#12 USDT0` 全部清晰可见 |
| **合计** | — | **`327,566 B` (`319.9 KiB`)** | **低于 `385 KiB` 目标 `65.1 KiB`** |

---

## 4. 本地门禁与 CLI 校验日志

### 4.1 自动化 Gate 套件（全项 PASS）
```text
BOARD_METRICS: {"panelTop":230,"theadBottom":256,"rowH":45,"fullVisible":12,"checksPassed":6,"checksFailed":0,"exactQuote":true}
CONSOLE_ERRORS: []  (覆盖 1-board, 2-detail, 3-filtered, 4-ledger 全部 4 条通道, Model Sandbox)
[PASS] determinism          10 files byte-identical across 2 clean runs (dossier sha256=eb6e2171ed7a7ca6)
[PASS] dashboard_files      app.js=48139B index.html=472B theme.css=12387B | sum=60998B | net_saved=3047B (>=2600) | http=false
[PASS] board_file           rows=169 wl=40/40 issue=null sha256=e4cd971e707364b1 (matches R3.1=true)
[PASS] farm_steps           min=225 max=366 (within 20..600)
[PASS] dossier_matches      byte-equal=true total=499412B (<=580000) text=61268B (<=64200) truncated=false
[PASS] protected_ids        14/14 present (missing=[])
[PASS] accounted_758        169+173+88+328=758
[PASS] vendor_integrity     match=true
```

### 4.2 官方 CLI 校验说明
- `node token-radar-01-kit/cli/makefun.mjs grade-local --kit token-radar-01-kit --bot work --driver process --worktree` 返回套件内置提示：`token-radar-01 is a program/v1 competition: its scorer and reference data are not published in the kit, so the house grades it from its competition directory`（dev kit 不含服务端私有 scorer）。
- `MAKEFUN_OFFLINE=1 node token-radar-01-kit/cli/makefun.mjs check --kit token-radar-01-kit --repo work --worktree`：**4 passed**（`competition_open`、`snapshot`、`license_osi`、`entrypoint`），仅 `transcripts_present` 待最终提交打包时提供。

---

## 5. 待确认事项（确认后立即启动阶段二）
1. **阶段一验收确认**：首屏 `230px` / 12 行 / 净省 `3,047 B` / `dossier.json = 499,412 B` 是否满意？
2. **阶段二顺手调高参考仓位确认**：如 §2.2 所述，在阶段二实施「策略一（规模弹性 EB + 双盲测 + `fitTokenOdds`）」时，是否同意同时按 `PLAN_CARBON_R4.md` §4.1 上调 `lib/model.ts` 的 `capitalForTvl` 参考仓位分档（不改估值公式，仅令 `2-detail.png` 真正达到 `High` + `net > +$15` + `cov ≥ 1.8x`）？
