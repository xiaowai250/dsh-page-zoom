# dsh-page-zoom

像浏览器整页缩放一样缩放 DeepSeek Harness 整个界面：字号、间距、控件一起变化，而不是只改字号。

Page zoom for the DeepSeek Harness web interface. Scaling is applied as CSS `zoom` on the document
root, so the layout viewport is divided by the factor and the page keeps filling the window.

## 快捷键 / Shortcuts

| 操作 / Action | 快捷键 / Keys |
| --- | --- |
| 放大一级（+10%）/ Zoom in | `Ctrl` + `Alt` + `=` |
| 缩小一级（−10%）/ Zoom out | `Ctrl` + `Alt` + `-` |
| 恢复 100% / Reset | `Ctrl` + `Alt` + `0` |

- 范围 70%–150%，每次 10%，到边界后不再变化。
- 比例保存在本机 `localStorage`（`dsh.pageZoom.v1`）；桌面端的页面源固定为 `dsh-app://app`，重启后仍然生效。
  用浏览器打开界面的回环地址时，端口每次启动都不同（源随之变化），所以那里还会额外写一份 cookie，
  它忽略端口，重启后同样能读回。
- 桌面端与浏览器端都带默认键位（Linux 浏览器由产品限制，需手动改键）。
- 三个动作都出现在「设置 → 通用设置 → 快捷键」里，可改键。
- 卸载或停用插件时自动恢复 100%。

## 安装 / Install

**想要「有新版就提示更新」→ 从 npm 安装**（推荐）—— **Plugins → Add plugin** 填 `dsh-page-zoom`
（或钉死版本 `dsh-page-zoom@1.0.3`）。这样每次发新版，插件页顶部会显示「N 个插件可更新」并给出更新按钮，
点开能看到 `从 x.y.z 更新到 a.b.c`、逐步进度，失败会自动回滚。

**国内网络（不用 Git、不用 npm registry）** — **Plugins → Add plugin**，填这一条 jsDelivr 直链：

```
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.3.tgz
```

cdn.jsdelivr.net 不通时换镜像（路径不变，逐个实测可用、内容校验一致）：
`gcore.jsdelivr.net` / `fastly.jsdelivr.net`，
或代理形式 `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.3.tgz`、
`https://ghfast.top/…`、`https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.3.tgz`。

其他方式：

1. **从 npm 安装** — **Plugins → Add plugin** 填 `dsh-page-zoom`（或 `dsh-page-zoom@1.0.3`）。
   包已在 npm 上，国内会自动走 `registry.npmmirror.com` 镜像。
2. **从插件市场索引安装** — **Plugins → Discover** 添加索引
   `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json`，
   然后点该条目的 Install（注意：索引条目指向 Git 源，点安装会 clone github.com，国内可能慢；
   网络条件一般时优先用上面的 tgz 直链）。
3. **从 Git 源安装** — 填 `github:xiaowai250/dsh-page-zoom`，或钉死 commit：
   `git+https://github.com/xiaowai250/dsh-page-zoom.git#773b4b766593514b2b5ddeacaab8322b6f840c8c`（这个 commit 是 1.0.0）。
4. **离线** — 下载仓库里的 `dist/dsh-page-zoom-1.0.3.tgz`，Add plugin 里填它的绝对路径。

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
- 只在主窗口生效。
- 浏览器端只在 Windows / macOS 上带默认键位：产品会拒绝浏览器里 Linux 的 `Ctrl` + `Alt` 组合，
  该平台需要在「快捷键」里自己指定一个可用组合。

## 工作原理 / How it works

`client.js` 通过 `window.__ModuleLoader__.load` 注册 Client 模块，向 `shortcuts` 与 `locale` 注册三个命令与中英文文案，
把缩放比例写到文档根元素的 `zoom`。非 100% 时在根元素加 `data-page-zoom` 并注入一段样式，
把「量出来再写回」的吸附页头退回普通布局，避免右侧按钮被 `clip-path` 裁掉。

三个命令同时声明桌面端与浏览器端默认键位（Linux 浏览器例外，见上）；比例先写 `localStorage`，
在 HTTP(S) 页面上再写一份同名 cookie，让浏览器端换端口重启后也能读回。

## 测试 / Tests

两层测试，都不需要 DSH 在跑：

**1. 纯 Node 逻辑测试**（`npm test`）——用最小 DOM 桩驱动 `client.js`，并从已安装的 DSH 里取真实的绑定规则
（`normalizeBinding` / `bindingKey` / `bindingIssue` / `isWebBindingAllowed`）校验默认键位，避免“产品会拒绝的默认键位”这类回归。

```
node --test test/client.test.mjs
```

找不到 DSH 安装目录时，依赖真实规则的两条断言会自动跳过（可用 `DSH_CLIENT_SHORTCUTS_SRC` 指定 `dsh-client-shortcuts/src` 路径）。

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

覆盖：真按键 `Ctrl+Alt+=/-/0` 的放大/缩小/复位与 70%–150% 边界、`zoom` 是否真的改变布局
（按钮矩形 264px→343px）、`data-page-zoom` 标记、`localStorage` 写入且桌面自定义源不写 cookie、
真实「插件」页页头的 `position`/`clip-path`/按钮是否被裁、回到 100% 后页头恢复吸附、重载后比例保留。
结果写 `test/desktop/results/`（已 gitignore）。

这个测试自己也会遇到两个坑，已在脚本里注释：`keybd_event` 必须传真实扫描码，否则 Chromium 推导出
`KeyboardEvent.code = ""`，任何按 `code` 匹配的绑定都不会命中；重载后要轮询等待插件重新应用，不能固定 `sleep`。

## 兼容性 / Compatibility

- `engines.dsh`: `>=0.2.0-0`（在 0.2.2-rc.5 上开发，0.3.0-rc.1 上复验）。
- 无运行时依赖：Client 半注入 `@deepseek-ai/dsh-client-shortcuts` 与 `@deepseek-ai/dsh-client-locale`，
  两者随 DSH 安装提供，因此包内不声明依赖。

## License

[MIT](LICENSE) © 2026 YG
