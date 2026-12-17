# 实时缩放读数 · dsh-page-zoom 1.2.0

日期：2026-12-17（Asia/Shanghai）  
环境：Windows 10 · DSH Desktop `0.3.0-rc.3` · 隔离 `DSH_HOME` 与独立 `--user-data-dir` · 真实渲染视口 `1280×820`、DPR 1 · 插件版本 `1.2.0`

## 结论

**新增“现在缩放到多少”的只读实时读数。隔离的真实 DSH Desktop 上 40/40 项通过，Node 单测 24/24 通过。**

| 状态 | 显示在哪里 | 视觉 |
| --- | --- | --- |
| 100%，侧栏展开 | 左侧栏底部，账号/设置入口上方 | 放大镜 +「界面缩放」+ 低调描边 `100%` 胶囊 |
| 非 100%，侧栏展开 | 同一位置 | 标签提亮，百分比胶囊反色为主题强调底、深色字 |
| Windows 收起侧栏 | 顶部标题栏空白带正中 | 同源紧凑胶囊 `界面缩放 150%`，居中、鼠标可穿透、不占焦点 |
| 任意非 Windows 的展开/收起 | 仅 `sidebar.footer.action` 中适合当前 `wide` 的形式 | 同一状态组件；标题栏副本的 Windows 显示条件不成立 |

两处显示由同一个实时因子驱动，同一时刻只有一份可见并进入可访问性树；100% 也明确显示。

![100% 展开侧栏右下角读数](assets/indicator-1.2.0/100-sidebar.png)

![150% 展开侧栏：反色高亮及原生布局](assets/indicator-1.2.0/150-sidebar.png)

## 实现

- **正确的归属地**：DSH 0.3 的 `sidebar.footer.action` 是宿主在侧栏脚专门分配的可叠加操作槽位；使用 `ctx.slots.inject` 注册，随槽位/插件卸载自动注销。
- **单因子，无第二份状态**：`FactorIndicator` 用 `React.useSyncExternalStore(subscribeFactor, readLiveFactor)` 订阅与 `applyFactor` 完全相同的闭包因子。`setFactor` 先写 `localStorage`/cookie、应用根 `zoom`，再通知监听器；不轮询、不读其他插件 DOM，也不为读数另存一个百分比。
- **默认主题克制，已缩放明确**：普通状态使用 `--dsw-alias-label-primary/secondary`、`--dsw-alias-bg-layer-1`、`--dsw-alias-border-l1`。非 100% 时胶囊背景改为 `--dsw-alias-brand-primary`、文字用 `--dsw-alias-bg-base`、描边随品牌色。实测该桌面主题的 `brand-primary` 是近白色，正好把深色主题里的灰描边胶囊翻成白底深字；浅色/彩色主题沿用各自的对比语义。
- **Windows 收起的盲点**：宿主 CSS 在 `html[data-windows-titlebar]` 的 `.collapsed .footArea { display:none }` 中把整个侧栏脚隐藏，包括底部读数。因此额外向 `shell.overlay` 贡献一个副本，用纯 CSS `html[data-windows-titlebar] [data-sidebar-collapsed="true"] .dsh-page-zoom-indicator-overlay { display:flex }` 只在 Windows 收起框架出现；未出现时是 `display:none`，屏幕阅读器与命中测试都看不到。它设 `pointer-events:none`，放在顶部空白带中间，`max-width:calc(100vw - 320px)`，不挡左上标题菜单，也不接收 Tab。
- **原生状态语义与本地化**：两处都是不可交互的 `div[role="status"]`，带 `aria-live="polite"`、`aria-atomic="true"`；可见文字标记为装饰性（`aria-hidden`），由 `aria-label` 给屏幕阅读器完整句子，例如「当前界面缩放：150%」。`title` 提示含当前比例和三组快捷键。字典为 `zh`/`en`，随 `ctx.locale` 更新；组件没有按钮或 `tabindex`。
- **生命周期**：插件卸载/停用会撤销两个槽位注册并清空因子监听器；原有撤销钩子仍调用 `applyFactor(1)` 将界面恢复 100%。没有 `slots` 服务的旧宿主中，可选 `ctx.inject(['slots'], …)` 不激活，快捷键完全保留。

源代码集中在 `client.js` 的 `HEADER_FIX` 样式尾部、`ZoomIndicator` 组件与 `ctx.inject(['slots'], …)` 注册；`index.js` Host 半仍为空实现，故无需新增 npm 依赖或默认键位。

## 真机回归（40/40）

脚本：`test/desktop/indicator-run.mjs --port 9341`  
机器可读报告：`test/desktop/results/indicator-1.2.0-final/report.json`（保留在本机工作区，结果目录通常不入 Git；六张原始截图中五张已随文档提交）。将 `npm pack` 生成的 `1.2.0` 发布候选包解包到隔离 profile 后再跑一次同一脚本，确认安装版本为 `1.2.0`、安装的 `client.js` SHA-256 `258C9BA394DB3A6FC958FC5BA86703704AE6553ADCDB2D77AC9C55474916530C` 与工作区一致，40/40 通过；此后只补充了文档与截图，没有改动运行代码。

### 展开态 100%

- `zoom=1`、无内联 `zoom`、无 `--dsh-page-zoom-factor`、无 `data-page-zoom`、`localStorage` 为复位值 `1`。
- 两处注册值为 `100%`，仅侧栏底部真实可见：视觉矩形 `x=8..272, y=736..770`（264×34），下方账号/设置入口 `top=778`，间隔 **8px**；不溢出页面。
- 可见文字为「界面缩放 100%」，含放大镜 SVG；`role=status`、`aria-live=polite`、`aria-atomic=true`、`aria-label=当前界面缩放：100%`，无可交互后代，`tabIndex=-1`。
- `title` 含「界面缩放 100%。Ctrl+Alt+= 放大，Ctrl+Alt+- 缩小，Ctrl+Alt+0 恢复 100%。」
- `shell.overlay` 备用节点 `display:none`，因此可访问树只有一份状态。

### 收起 Windows 侧栏

- 宿主的侧栏脚节点被隐藏（其子读数 rect 为 0），备用读数自动显示，仍只有 **1** 个可见/可访问节点。
- 100%：`x=568..712, y=5..35`，宽 144.6px，中心 `x=640` 与视口中心一致；在顶部 40px 标题栏内。
- `pointer-events:none`；中心点 `elementFromPoint` 命中下层框架而非读数；`tabIndex=-1`，无按钮或可聚焦后代。

### 真实键盘从 110% 到 200%（保持收起）

通过 Chromium `Input.dispatchKeyEvent` 发送完整的 Ctrl↓ Alt↓ =↓ =↑ Alt↑ Ctrl↑，不是直接改 `localStorage` 或调用内部 setter。

| 读数 | 可访问名称 / 存储 / 根 zoom | 顶部胶囊视觉矩形（宽×高） |
| --- | --- | --- |
| 110% | `当前界面缩放：110%` / `1.1` / `1.1` | `x=560.7..719.3, y=5.5..38.5`（158.5×33） |
| 120% | `当前界面缩放：120%` / `1.2` / `1.2` | `x=553.7..726.3, y=6..42`（172.7×36） |
| 130% | `当前界面缩放：130%` / `1.3` / `1.3` | `x=546.7..733.3, y=6.5..45.5`（186.7×39） |
| 140% | `当前界面缩放：140%` / `1.4` / `1.4` | `x=539.7..740.3, y=7..49`（200.7×42） |
| 150% | `当前界面缩放：150%` / `1.5` / `1.5` | `x=532.6..747.4, y=7.5..52.5`（214.8×45） |
| 160% | `当前界面缩放：160%` / `1.6` / `1.6` | `x=525.6..754.4, y=8..56`（228.9×48） |
| 170% | `当前界面缩放：170%` / `1.7` / `1.7` | `x=518.7..761.3, y=8.5..59.5`（242.9×51） |
| 180% | `当前界面缩放：180%` / `1.8` / `1.8` | `x=511.5..768.5, y=9..63`（257×54） |
| 190% | `当前界面缩放：190%` / `1.9` / `1.9` | `x=504.5..775.5, y=9.5..66.5`（271×57） |
| 200% | `当前界面缩放：200%` / `2` / `2` | `x=495.4..784.6, y=10..70`（289.1×60） |

每档还验证：可见实例数为 1、文字以对应百分比结尾、`data-page-zoom-indicator` 属性一致、`title` 更新、跨过根缩放后仍水平居中（中心误差 <0.01px）、完整在视口内、页面文档尺寸始终 `1280×820` 无滚动溢出、`data-page-zoom` 和存储同步。200% 时额外按一次放大仍是 `200%`；按一次缩小到 `190%` 显示同步下降。

![150% 收起侧栏后的标题栏居中读数](assets/indicator-1.2.0/150-collapsed-fallback.png)

![200% 收起侧栏后的标题栏读数，仍完整可见](assets/indicator-1.2.0/200-collapsed-fallback.png)

### 高亮、复位与低倍率

- 200% 收起态：胶囊文字 `rgb(21,21,23)`、背景 `rgb(249,250,251)`、边框 `rgb(249,250,251)`。
- 对照 100% 收起态：文字 `rgb(249,250,251)`、背景 `rgb(44,44,46)`、边框 `rgba(255,255,255,0.06)`。两者不同，证明反色高亮是实际计算样式，不是仅写在 CSS 里。
- `Ctrl+Alt+0`：根 `zoom=1`、清除内联 zoom/因子/`data-page-zoom`，存储改回 `1`，读数显示 100% 且上述三项颜色完全恢复基线。
- 收起态继续按真实 Ctrl+Alt+-：读数依次 90% → 80% → 70%，均可见且同一时刻仅一份；70% 再按一次仍 70%，存储 `0.7`、根 zoom `0.7`，无漂移。

### 重新展开、150% 强调与刷新恢复

- 展开后底部读数回归、标题栏副本隐藏。底部 150%：`x=12..408, y=694..745`（396×51），账号入口 `top=757`，仍间隔 8px；文字 `rgb(21,21,23)`、底 `rgb(249,250,251)`；文档无溢出。
- `Page.reload({ignoreCache:true})` 后：读数直接显示 `150%`、`aria-label=当前界面缩放：150%`、`zoom=1.5`、`--dsh-page-zoom-factor=1.5`、`localStorage=1.5`，标记存在；不需重新按键。
- 最后按 `Ctrl+Alt+0` 回到 100%，底部胶囊恢复文字 `rgb(249,250,251)` / 底 `rgb(35,35,36)`，与初始基线一致。

![100% 收起侧栏时的静默描边读数](assets/indicator-1.2.0/100-collapsed-fallback.png)

## 自动测试与边界

- **Node：`npm test` / `node --test test/client.test.mjs`，24/24。** 除既有键位合法性、70%–200% 边界、持久化、cookie、卸载清理外，新增五组读数测试：槽位注册与两种形式、订阅通知/退订与实时渲染、英文/中文与无障碍文案、插件生命周期/主题令牌契约，以及无 `slots` 时的缩放降级。
- **真桌面：40/40。** 测试进程只附加到独立调试端口9341；从未对承载当前对话的真实 DSH 主窗口发快捷键、点击或重启。隔离实例的首启欢迎页仅用 DOM `.click()` 点「稍后配置」，之后所有缩放动作走 CDP 真实键序。
- 读数回归在 `1280×820` 隔离渲染视口完成，包含 70%–200% 全部步进。1.1.1 的四类缩放兼容与 2560×1400 上 packed 活跃会话适配代码未改，其历史结果见 [COMPAT-0.3.0-rc.3.md](COMPAT-0.3.0-rc.3.md) 与 [CHAT-PANEL-1.1.1.md](CHAT-PANEL-1.1.1.md)；本轮未重新跑那两套长回归。
- 仅 Windows 10 的真实 0.3.0-rc.3 实测了两处显示切换。macOS/Linux 的侧栏收起 DOM 未在真机覆盖：在非 Windows 或无 `data-windows-titlebar` 的宿主上标题栏副本保持隐藏，若宿主保留侧栏脚，读数显示在底部 rail/wide 槽位；若宿主像 Windows 一样整体隐藏脚部，则该平台没有标题栏副本。旧 DSH 0.2.x 无 `slots` 时不显示读数，缩放功能保留。
- 读数不提供点击动作，所以没有新增快捷键、菜单项或设置开关；主题切换时颜色由 CSS 变量自动更新，语言切换由槽位注入的 `t` 更新。
