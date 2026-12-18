# dsh-page-zoom

像浏览器整页缩放一样缩放 DeepSeek Harness 整个界面：字号、间距、控件一起变化，而不是只改字号。当前版本 **1.2.3**，缩放范围 **70%–200%**；活跃会话里的「环境」卡片、输入区与右侧栏均已做高倍率适配，并在 Windows 左侧栏底部「更多」这一行的最右端显示一个极简的实时百分比。

Page zoom for the DeepSeek Harness web interface. Scaling is applied as CSS `zoom` on the document
root, so the layout viewport is divided by the factor and the page keeps filling the window.

> 1.2.3 已发布到 npm registry 并推送到 GitHub `main`。它按用户指定的位置，把展开侧栏时的唯一徽标移到左下角**「更多」行右端**，只显示百分比；可选更新控件出现时自动让到其左侧，侧栏收起时同一元素复用为标题栏「应用 / 编辑」后的备位。1.2.3 在 DSH Desktop **0.3.0-rc.3** 隔离实例完成 42/42 项真机回归；1.1.1 的 32 项兼容回归与 156 项活跃会话回归是此前基线。其他机器可在 **插件 → 添加插件** 直接填 `dsh-page-zoom`（或钉死 `dsh-page-zoom@1.2.3`）。

## 快捷键 / Shortcuts

| 操作 / Action | 快捷键 / Keys |
| --- | --- |
| 放大一级（+10%）/ Zoom in | `Ctrl` + `Alt` + `=` |
| 缩小一级（−10%）/ Zoom out | `Ctrl` + `Alt` + `-` |
| 恢复 100% / Reset | `Ctrl` + `Alt` + `0` |

- 范围 70%–200%，每次 10%，到边界后不再变化；100% 时完全移除内联 `zoom` 与补偿标记。
- 比例保存在本机 `localStorage`（`dsh.pageZoom.v1`）；桌面端的页面源固定为 `dsh-app://app`，重启后仍然生效。
  用浏览器打开界面的回环地址时，端口每次启动都不同（源随之变化），所以那里还会额外写一份 cookie，
  它忽略端口，重启后同样能读回。
- 桌面端与浏览器端都带默认键位（Linux 浏览器由产品限制，需手动改键）。
- 三个动作都出现在「设置 → 通用设置 → 快捷键」里，可改键。
- 卸载或停用插件时自动恢复 100%。

## 实时缩放读数 / Live zoom readout

- **展开侧栏的位置**：左下角「更多」账号菜单按钮内部最右端，一个很小的圆角徽标。视觉内容**严格只有百分比**，例如 `160%`；没有放大镜、标题、说明文字或额外按钮。
- **克制的中性样式**：24px 高、12px 字号、8px 圆角、深色中性底和极细边框，与标题栏融为一体。100% 时文字较柔和；非 100% 只把文字与边框略微提亮，不再反白填充，也不占据输入区、侧栏脚或会话正文。
- **始终只有同一个元素**：由单个 `shell.overlay` 槽位注册。展开时按「更多」按钮的实时矩形放在该按钮内部，右缘内缩 12 CSS px、垂直居中；`pointer-events:none`，点击徽标仍命中「更多」按钮。如果同行出现「新版本」等更新/连接控件导致按钮缩短，或登录后按钮变高，`ResizeObserver` 会重新测量，徽标始终留在「更多」按钮内，不覆盖右侧独立控件。100% 时整行宽时徽标 `x=213..260`（按钮 `8..272`）；有更新按钮时按钮 `8..192`，徽标 `133..180`。
- **收起侧栏**：同一元素回退到标题栏左上角「应用 / 编辑」之后（`x=192`，距菜单右缘 10 CSS px），不会生成第二份。侧栏状态切换、收起动画和缩放期间始终只有一个 `[data-page-zoom-indicator]`；100% 也明确显示 `100%`。
- 徽标直接订阅驱动 `zoom` 的同一个因子：每按一次快捷键都立即更新，70%–200% 边界、`Ctrl+Alt+0` 复位和刷新后自动恢复都会如实显示；不存在第二份比例状态。它不拦截鼠标、不占 Tab 焦点，带有 `role="status"`、`aria-live="polite"`、`aria-atomic="true"` 和本地化的 `aria-label` / `title`。
- 使用 React 19 外部存储订阅与 DSH 主题别名，自动跟随明暗主题和中英文界面，不读取其他插件的 DOM。宿主没有 `slots` 服务时只跳过徽标，缩放快捷键仍可用；非 Windows 平台不套用此 Windows 标题栏几何，因此不显示该徽标，避免遮挡各自的原生界面。

## 安装 / Install

**想要「有新版就提示更新」→ 从 npm 安装**（推荐）—— **Plugins → Add plugin** 填 `dsh-page-zoom`
（或钉死版本 `dsh-page-zoom@1.2.3`）。这样每次发新版，插件页顶部会显示「N 个插件可更新」并给出更新按钮，
点开能看到 `从 x.y.z 更新到 a.b.c`、逐步进度，失败会自动回滚。

**国内网络（不用 Git、不用 npm registry）** — **Plugins → Add plugin**，填这一条 jsDelivr 直链：

```
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.2.3.tgz
```

cdn.jsdelivr.net 不通时换镜像（路径不变，逐个实测可用、内容校验一致）：
`gcore.jsdelivr.net` / `fastly.jsdelivr.net`，
或代理形式 `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.2.3.tgz`、
`https://ghfast.top/…`、`https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.2.3.tgz`。

其他方式：

1. **从 npm 安装** — **Plugins → Add plugin** 填 `dsh-page-zoom`（或 `dsh-page-zoom@1.2.3`）。
   包已在 npm 上，国内会自动走 `registry.npmmirror.com` 镜像。
2. **从插件市场索引安装** — **Plugins → Discover** 添加索引
   `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json`，
   然后点该条目的 Install（注意：索引条目指向 Git 源，点安装会 clone github.com，国内可能慢；
   网络条件一般时优先用上面的 tgz 直链）。
3. **从 Git 源安装** — 填 `github:xiaowai250/dsh-page-zoom`，或钉死 commit：
   `git+https://github.com/xiaowai250/dsh-page-zoom.git#773b4b766593514b2b5ddeacaab8322b6f840c8c`（这个 commit 是 1.0.0）。
4. **离线** — 下载仓库里的 `dist/dsh-page-zoom-1.2.3.tgz`，Add plugin 里填它的绝对路径。

安装完成后快捷键立即生效，无需重启（Host 侧为空实现，能力全部在 Client 半）。

## 更新 / Updates

DSH 插件管理器只对**特定安装来源**提供更新提示，按来源区分：

| 安装方式 | 有新版时对方看到什么 |
| --- | --- |
| **npm registry**（`dsh-page-zoom`、`dsh-page-zoom@x.y.z`） | 插件页顶部「N 个插件可更新」+ 每条一个「更新」按钮，点开能看到 `从 x.y.z 更新到 a.b.c`、逐步进度、失败自动回滚 |
| **插件市场索引**（Discover 里 Install，条目源为 npm） | 市场卡片上「将 xxx 更新到 a.b.c」，同样走更新流程 |
| **Git commit 安装**（`github:...#<40 位 commit>`） | 不会自动发现新 commit；要在更新面板里手填新的 commit 规格 |
| **tgz 直链 / 本地路径 / `link:`** | 不会提示更新，需手动卸载重装 |

所以本仓库的发版流程就是（`scripts/release.mjs`）：

```powershell
node scripts/release.mjs patch    # 1.0.1 -> 1.0.2：改 package.json、重打包、提交、推送
npm publish                       # 上传该版本到 npm
node scripts/release.mjs --index-only   # 确认 npm 已有该版本后，把市场索引指向它并推送
```

索引脚本会先 `npm view` 确认该版本**确实在 npm 上**，避免市场卡片指向一个 404 的版本。

发布用的凭据是 npm 账号里一枚 **Granular Access Token**（All packages、Read and write、勾选 Bypass 2FA、90 天有效期），
写在 `~/.npmrc` 的 `//registry.npmjs.org/:_authToken=`。npm 现已不支持新开 TOTP，账号没有安全密钥时写操作只能走邮箱验证码，
所以这枚令牌是让 `npm publish` 无需二次验证的关键；到期前重新生成一枚替换即可。

## 已知限制 / Known limitations

- `Ctrl` + `=` 已被产品内置的字号快捷键占用（固定绑定），所以整页缩放使用 `Ctrl` + `Alt` 组合键。
- 侧边栏拖拽按鼠标像素移动，缩放不为 100% 时拖拽速度与光标会有轻微差异。
- 非 100% 时「插件」等页面的页头不再吸附在顶部（页面用 `getBoundingClientRect()` 量出页头位置再写回 CSS，
  缩放会二次缩放这些绝对定位值，导致裁切），回到 100% 后恢复。
- 200% 时有效布局宽度变窄，界面会自然进入更紧凑的响应式排布（例如部分文案收成图标、部分设置项需要滚动）；
  这是整页缩放的预期行为。窗口较小时，建议用快捷键临时回到 100% 或 150% 完成复杂配置。
- 190%–200% 在 2560px 宽窗口上的「环境」停靠面板由 packed 补偿保住；物理窗口窄于 2400px 时保留 DSH 原生的浮层/折叠降级，不会强行挤压输入区。
- 只在主窗口生效。
- 浏览器端只在 Windows / macOS 上带默认键位：产品会拒绝浏览器里 Linux 的 `Ctrl` + `Alt` 组合，
  该平台需要在「快捷键」里自己指定一个可用组合。
- 实时读数使用 DSH 0.3 的 Client `slots` 服务；没有该服务的旧宿主上三个快捷键照常工作，只是不显示徽标。徽标只在 Windows Desktop（`html[data-windows-titlebar]`）启用：展开贴「更多」行右端，收起贴标题栏菜单后；macOS、Linux 与浏览器宿主未重新实测，不显示徽标以避免与各自界面重叠。

## 工作原理 / How it works

`client.js` 通过 `window.__ModuleLoader__.load` 注册 Client 模块，向 `shortcuts` 与 `locale` 注册三个命令与中英文文案，
把缩放比例写到文档根元素的 `zoom`。非 100% 时在根元素加 `data-page-zoom` 并注入一段样式，
并写入无单位因子 `--dsh-page-zoom-factor`。样式做四类高倍率补偿：

1. 把「量出来再写回」的吸附页头退回普通布局，避免右侧按钮被 `clip-path` 裁掉。
2. DSH 0.3.0-rc.3 的右侧栏用 `getBoundingClientRect()` 的视觉宽度决定面板宽度；根元素缩放后该值已被放大，
   分栏时把它固定到真实网格轨道宽度，全屏时用「未缩放的 `100vw` ÷ 当前因子」并扣除 Windows 左侧栏轨道；
   只修正处于打开状态的面板，关闭动画仍由宿主管理。
3. 顶层弹窗以固定遮罩为包含块。设置面板原本用未缩放的 `100vh` 计算高度，在 200% 时会比视口还高，
   标题和关闭按钮被顶出屏幕。对直接位于 `role=presentation` 遮罩下的 `role=dialog` 面板加上基于已缩放遮罩的
   `max-height` / `max-width` 约束，使设置等弹窗始终留在视口内。
4. 真实活跃会话旁的「环境」是 DSH Session 面板：停靠探针写成 `1px`，但在部分倍率下 CSS 取整后只有 `0.994–0.998px`，
   宿主 `ResizeObserver` 因而误判无空间并隐藏面板；有时宿主仍为它预留输入区空间，于是输入区看起来偏左。
   插件只对宿主公式本来为正的结果乘 `1.05` 越过 `1px` 门槛（零仍是零）。190%+ 在宽窗口进入 `packed`：
   临时放开宿主的 `--dsh-chat-end-reserve-max`，让宿主自己把面板与输入区排开；离开该档位或回到 100% 即清除。

实时读数通过 `ctx.inject(['slots'], …)` 可选接入，**只注册一个** `shell.overlay` 条目。它是一个绝对定位、`pointer-events:none` 的徽标，`React.useSyncExternalStore` 订阅同一个闭包因子与 `Set` 监听器；设置、复位、卸载时同步更新或释放。展开态 CSS 使用 `right/bottom: var(--dsh-page-zoom-more-right/bottom)`，无法测量时回退到280px侧栏的右缘内缩12px/垂直居中。运行时查询 DSH 的 `button[data-signed-out]` 与 `[data-shell-overlay]` 矩形，用当前根 zoom 换算 CSS 距离写入这两个属性；`ResizeObserver` 跟踪按钮宽度/高度（更新按钮出现、侧栏拖宽、登录态），`MutationObserver` 跟踪节点挂载，快捷键改倍率时同步重测。收起态 CSS 把同一元素放到 `top:8px; left:192px`，紧邻右移到182px的「应用 / 编辑」菜单，间距随倍率恒为10 CSS px。组件只有一个文本子节点，没有隐藏的第二实例或重复读数。

三个命令同时声明桌面端与浏览器端默认键位（Linux 浏览器例外，见上）；比例先写 `localStorage`，
在 HTTP(S) 页面上再写一份同名 cookie，让浏览器端换端口重启后也能读回。

## 测试 / Tests

六层验证；前三层不需要 DSH 在跑，后三层在隔离的真实 Desktop 实例上跑：

**1. 纯 Node 逻辑测试**（`npm test`）——用最小 DOM 桩驱动 `client.js`，并从已安装的 DSH 里取真实的绑定规则
（`normalizeBinding` / `bindingKey` / `bindingIssue` / `isWebBindingAllowed`）校验默认键位，避免“产品会拒绝的默认键位”这类回归。

```
node --test test/client.test.mjs
```

找不到 DSH 安装目录时，依赖真实规则的两条断言会自动跳过（可用 `DSH_CLIENT_SHORTCUTS_SRC` 指定 `dsh-client-shortcuts/src` 路径）。1.2.3 起共 **24** 项，包括唯一注册、纯百分比文本且无图标/标签、外部存储订阅、中英文与无障碍名称、100%→200%→70% 数值、中性样式令牌、卸载清理以及无 `slots` 时的降级。

**2. 真浏览器界面测试**（`npm run test:browser`，然后打开 `http://127.0.0.1:8899/test/browser/index.html`）——
在真实 Chromium 里加载真正的 `client.js`，验证 DOM 桩测不到的东西：`getComputedStyle(html).zoom`、
被 zoom 真实缩放的 `getBoundingClientRect()`、cookie 在 `localStorage` 为空的重新加载后仍能恢复比例、
以及页头修复样式表对「量出来再写回」的页头是否真的解除裁切（对照页 `?p=5` 是同一页头关掉修复的样子）。

阶段：`?p=1` 主流程 + 边界 + 空白值 → `?p=2` 仅靠 cookie 恢复（停留 60 秒便于肉眼确认）→ `?p=3` 页头修复与收尾；
`?p=4` / `?p=5` 是页头修复开/关的对照截图页。

**3. 桌面端真机测试**（需先带调试端口启动 App）——在 **DeepSeek Harness 桌面端本尊**上跑，用 `user32` 发真实键盘事件，
用 CDP 读渲染器真实状态（`dsh-app://app` 源、`data-platform`、`dshDesktop` 桥都在）：

```
"C:\...\DeepSeek Harness.exe" --remote-debugging-port=9333
node test/desktop/attach-run.mjs 9333
```

覆盖：真按键 `Ctrl+Alt+=/-/0` 的放大/缩小/复位与 70%–200% 边界、`zoom` 是否真的改变布局、
`data-page-zoom` 标记、`localStorage` 写入且桌面自定义源不写 cookie、真实「插件」页页头是否被裁、
回到 100% 后页头恢复吸附、重载后比例保留。结果写 `test/desktop/results/`（已 gitignore）。

这个测试自己也会遇到两个坑，已在脚本里注释：`keybd_event` 必须传真实扫描码，否则 Chromium 推导出
`KeyboardEvent.code = ""`，任何按 `code` 匹配的绑定都不会命中；重载后要轮询等待插件重新应用，不能固定 `sleep`。

**4. DSH 0.3.0-rc.3 / 200% 真机兼容回归**（需先启动一个带调试端口的隔离 Desktop 实例）：

```powershell
node test/desktop/compat-run.mjs --port 9341
```

脚本只附加到指定 CDP 端口，不重启应用。它用真实键盘事件从 100% 连按到 200%，检查硬上限、尺寸是否真实翻倍、
插件页页头、添加插件弹窗、设置弹窗、快捷键面板、右侧栏分栏/全屏/收起、150% 中间档位、重载恢复 200%、
复位后宿主原生吸附页头是否恢复。每个控件既量矩形又做 `elementFromPoint` 命中测试；报告 `report.json`
与截图落在 `test/desktop/results/compat-<时间>/`。隔离启动步骤见 `docs/COMPAT-0.3.0-rc.3.md`。

**5. 真实活跃会话「环境」面板与输入区居中回归**（需先在隔离实例里发一条消息形成活跃会话）：

```powershell
node test/desktop/chat-panel-run.mjs --port 9344
```

用真实快捷键从 100% 走到 200% 再降回 70%，每一档检查「环境」卡片仍为 `docked` 且在视口内、停靠探针 ≥1px、
输入区右缘与卡片左缘留有空隙且不重叠、输入区相对自己的 composer seat 居中、页面无滚动溢出。
用户实际反馈的 110%–200% 及 70%–90% 共 **156/156** 项通过；问题分析与数据见 `docs/CHAT-PANEL-1.1.1.md`。

**6. 实时缩放读数真机回归**（隔离 Desktop 实例已安装候选包；窗口保持可见）：

```powershell
node test/desktop/indicator-run.mjs --port 9341
```

用真实 `Ctrl+Alt+=/-/0` 键序验证：整个页面始终只有 1 个读数节点，内容严格只有百分比。100% 展开、存在更新按钮时徽标在缩短的「更多」按钮内 `x=133..180, y=782..806`（右距12px），隐藏更新按钮后整行按钮变宽到 `8..272`，`ResizeObserver` 自动把徽标移到 `213..260`；两种状态下点击中心均穿透命中 `账号菜单` 按钮。收起时同一节点移到标题栏 `x=192..239` 跟随右缘182的菜单。110%–200% 与 90%–70% 每档同步更新，标题栏间距为 `11…20px` 与 `9,8,7px`，等于 `10×倍率`；160% 展开（整行「更多」）徽标 `342..416 × 759.2..797.6`，按钮 `12.8..435.2 × 752.8..804`，右距19.2px、中心对齐；收起动画5次采样、重新展开和刷新后始终只有一个 `160%`。在 1280×820 隔离窗口实测 **42/42** 通过，报告与六张原始截图为 `test/desktop/results/more-1.2.3-final/report.json`，归纳见 `docs/INDICATOR-1.2.3.md`。

## 兼容性 / Compatibility

- `engines.dsh`: `>=0.2.0-0`，范围未收紧。**1.2.3 的「更多」行/标题栏复用徽标真机回归在 Desktop 0.3.0-rc.3、Windows 10、1280×820 隔离窗口**完成，42/42 通过；底层缩放、页头修复、右栏/弹窗补偿与环境面板停靠代码自 1.1.1 起未改，1.1.1 当时在 2560×1400 完成 32+156 项回归。0.2.x 旧版本未重新跑真机，其中无 `slots` 的宿主按设计仅不含徽标；macOS/Linux 未实测，当前不启用。展开态用按钮真实矩形动态对齐，收起态标题栏偏移按中文 Windows Desktop 的应用/编辑菜单校准。
- 无 npm 运行时依赖：Client 半注入 `@deepseek-ai/dsh-client-shortcuts` 与 `@deepseek-ai/dsh-client-locale`，并从宿主共享模块表 `require('react')`；两者随 DSH 安装提供，因此包内不声明 dependencies。

## License

[MIT](LICENSE) © 2026 YG
