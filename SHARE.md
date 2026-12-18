# 给别人装 dsh-page-zoom（1.2.3）

一句话：对方在 DeepSeek Harness 里打开 **插件 → 添加插件**，填 `dsh-page-zoom`，装完 `Ctrl+Alt+=` 立刻生效，不用重启。缩放范围 **70%–200%**，每次 10%；Windows 左侧栏底部「更多」这一行的最右端只显示一个极简百分比，例如 `160%`。

前置：对方的 DSH 满足 `engines.dsh >= 0.2.0-0`。1.2.3 在 Windows 10 · Desktop `0.3.0-rc.3` 上完成 42/42 项「更多」行徽标真机回归；底层缩放、页头、右栏、弹窗与活跃会话补偿沿用已回归的 1.1.1。更早的 0.2.x、macOS/Linux 未在本次重新实测，兼容要求没有收紧。

## 方式一（推荐）：从 npm 安装，以后能收到更新提示

1. 在目标机器打开 DSH → **插件** → 右上 **＋ 添加插件**。
2. 输入包名，二选一：
   - `dsh-page-zoom`：跟随最新版，推荐。
   - `dsh-page-zoom@1.2.3`：钉死本次版本。
3. 点安装；列表里出现「**界面缩放 / Page zoom**」且版本为 `1.2.3` 即成功。
4. 不需要拷贝本机文件，也不依赖作者的磁盘路径。以后再发新版，插件页顶部会出现更新提示。

npm 安装源保持默认即可；DSH 会探测 `registry.npmjs.org` 与 `registry.npmmirror.com`，国内网络可能稍晚同步到 1.2.3，装不到时可临时指定 `dsh-page-zoom@1.2.3` 或用下面的 tgz。

## 方式二：插件市场里点一下

在 **插件市场 / Discover** 添加索引：

```text
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json
```

索引不通时可把 `cdn.jsdelivr.net` 换成 `fastly.jsdelivr.net`，或使用：

```text
https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json
```

找到「界面缩放 / Page zoom」→ **Install**。索引中的 `1.2.3` 来源为 npm，因此同样支持后续更新提示。

## 方式三：npm 不通时，用预打包 tgz

在 **添加插件** 里填下面任意一条直链，都是同一个发布包：

- `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.2.3.tgz`
- `https://fastly.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.2.3.tgz`
- `https://gcore.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.2.3.tgz`
- `https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.2.3.tgz`
- `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.2.3.tgz`

> tgz 直链、本地文件、目录或 `link:` 安装不会提示更新；要更新时重新安装新版即可。

## 方式四：目标机器不能联网

1. 把仓库的 `dist/dsh-page-zoom-1.2.3.tgz` 拷给对方（U 盘、内网共享均可）。校验文件未被改坏：

   ```powershell
   certutil -hashfile dsh-page-zoom-1.2.3.tgz SHA256
   ```

   该哈希可直接与 npm registry 下载的 `dsh-page-zoom@1.2.3` tarball 核对：`npm view dsh-page-zoom@1.2.3 dist.tarball dist.integrity --json`。

2. 对方 **插件 → 添加插件** 里填该 tgz 的**绝对路径**，例如 `C:\Users\someone\Downloads\dsh-page-zoom-1.2.3.tgz`。
3. 也可以把源码发布包解压后的目录给对方填绝对路径（DSH 以 link 方式接入，适合作者远程排障）。运行插件本身不需要安装任何 npm 依赖。

## 装完怎么确认

- 插件页出现「**界面缩放 / Page zoom**」`v1.2.3`；详情页里的范围文案是 70%–200%。
- 按 `Ctrl + Alt + =` 可从 100% 逐级放大到 110%…200%；到 200% 后继续按不再变化。
- 按 `Ctrl + Alt + -` 缩小，按 `Ctrl + Alt + 0` 复位到 100%。
- 看 **左下角「更多」这一行的最右端**：只有一个很小的圆角徽标，内容严格只是 `100%`，并按快捷键实时变为 `110%`…`200%`。它不挡点击，点徽标仍会打开「更多」菜单；没有放大镜、标题、说明文字或第二份读数。若「更多」旁边出现「新版本」按钮，徽标会自动留在「更多」按钮内部，不压住更新按钮。
- 收起侧栏后，同一个徽标暂时回到标题栏左上角「应用 / 编辑」之后；展开后回到「更多」行右端，始终只有一份。
- 100% 时徽标文字较柔和；非 100% 只把文字和细边框略微提亮，不做白底反色。它跟随主题、中英文无障碍名称，只读、鼠标可穿透、不占 Tab 焦点；非 Windows 平台不启用该位置。
- **设置 → 通用设置 → 快捷键** 的「应用操作」分组中有「放大界面 / 缩小界面 / 重置界面缩放」三条，可改键。
- 刷新或重启后保留上次比例，读数也直接显示恢复后的值。200% 时检查插件页右上操作按钮、设置面板标题栏和关闭按钮、右侧栏分栏/全屏均为完整可见。
- 打开一个已有消息的活跃会话：右侧「环境」卡片应保持可见，底部输入区与卡片不重叠；在 110%–200% 间切换时均成立。

## 它做什么、不做什么

- 在文档根元素设置 CSS `zoom`，字号、间距、控件一起缩放；不是只改聊天字号，也不会联网。
- 只使用 `localStorage`（`dsh.pageZoom.v1`）保存比例；用浏览器访问回环 HTTP 地址时另写 cookie `dsh.pageZoom` 以便换端口后恢复。桌面 `dsh-app://app` 源只写 localStorage。
- 在 DSH 0.3.0-rc.3 上补偿四类高倍率宿主测量问题：插件页吸附页头被裁、右侧栏宽度超出网格轨道、设置弹窗被未缩放的 `100vh` 撑出屏幕、活跃会话「环境」停靠探针因 subpixel 宽度低于 1px 被误判无空间。100% 时这些补偿全部不生效。
- 实时徽标只注册一个 `shell.overlay` 槽位：展开侧栏时用 `ResizeObserver` 读取「更多」按钮真实矩形，贴在按钮内部右端（内缩12 CSS px、垂直居中），更新控件出现或登录态改变时自动重测；收起时同一元素用 CSS 回退到标题栏应用/编辑菜单之后。订阅同一缩放因子并随主题/语言更新；100% 也显示，非 100% 只轻度提亮；不创建第二副本。旧宿主没有 `slots` 时快捷键仍可用，仅不显示徽标；非 Windows 宿主保持隐藏以避免遮挡各自界面。
- 停用或卸载插件时恢复 100%，并移除徽标、槽位和外部存储监听器。

## 已知限制

- `Ctrl + =` 被产品内置的字号快捷键占用，整页缩放使用 `Ctrl + Alt` 组合。
- 非 100% 时侧边栏拖拽按鼠标像素移动，速度可能略有差异；非 100% 时插件页页头改为随内容滚动，回到 100% 恢复吸附。
- 200% 时有效布局宽度减半，部分按钮自然收成图标、部分设置项需要滚动；小窗口下可临时降到 150%/100% 操作。
- 浏览器端 Linux 的 `Ctrl + Alt` 默认键位会被产品拒绝，需要自己改键。
- 徽标只在提供 Client `slots` 的 Windows Desktop DSH 0.3 上显示；旧宿主或非 Windows 平台按设计保持仅缩放，不套用 Windows 位置。

1.2.3 实测数据、截图和可复现步骤见仓库的 `docs/INDICATOR-1.2.3.md`；1.1.1 及更早的缩放兼容数据见 `docs/COMPAT-0.3.0-rc.3.md`、`docs/CHAT-PANEL-1.1.1.md`。
