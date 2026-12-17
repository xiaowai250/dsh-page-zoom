# 给别人装 dsh-page-zoom（1.1.1）

一句话：对方在 DeepSeek Harness 里打开 **插件 → 添加插件**，填 `dsh-page-zoom`，装完 `Ctrl+Alt+=` 立刻生效，不用重启。缩放范围 **70%–200%**，每次 10%。

前置：对方的 DSH 满足 `engines.dsh >= 0.2.0-0`。1.1.1 在 Windows 10 · Desktop `0.3.0-rc.3` 上完成真机回归；更早的 0.2.x、macOS/Linux 未在本次重新实测，兼容要求没有收紧。

## 方式一（推荐）：从 npm 安装，以后能收到更新提示

1. 在目标机器打开 DSH → **插件** → 右上 **＋ 添加插件**。
2. 输入包名，二选一：
   - `dsh-page-zoom`：跟随最新版，推荐。
   - `dsh-page-zoom@1.1.1`：钉死本次版本。
3. 点安装；列表里出现「**界面缩放 / Page zoom**」且版本为 `1.1.1` 即成功。
4. 不需要拷贝本机文件，也不依赖作者的磁盘路径。以后再发新版，插件页顶部会出现更新提示。

npm 安装源保持默认即可；DSH 会探测 `registry.npmjs.org` 与 `registry.npmmirror.com`，国内网络可能稍晚同步到 1.1.1，装不到时可临时指定 `dsh-page-zoom@1.1.1` 或用下面的 tgz。

## 方式二：插件市场里点一下

在 **插件市场 / Discover** 添加索引：

```text
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json
```

索引不通时可把 `cdn.jsdelivr.net` 换成 `fastly.jsdelivr.net`，或使用：

```text
https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json
```

找到「界面缩放 / Page zoom」→ **Install**。索引中的 `1.1.1` 来源为 npm，因此同样支持后续更新提示。

## 方式三：npm 不通时，用预打包 tgz

在 **添加插件** 里填下面任意一条直链，都是同一个发布包：

- `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.1.1.tgz`
- `https://fastly.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.1.1.tgz`
- `https://gcore.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.1.1.tgz`
- `https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.1.1.tgz`
- `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.1.1.tgz`

> tgz 直链、本地文件、目录或 `link:` 安装不会提示更新；要更新时重新安装新版即可。

## 方式四：目标机器不能联网

1. 把仓库的 `dist/dsh-page-zoom-1.1.1.tgz` 拷给对方（U 盘、内网共享均可）。校验文件未被改坏：

   ```powershell
   certutil -hashfile dsh-page-zoom-1.1.1.tgz SHA256
   ```

   该哈希可直接与 npm registry 下载的 `dsh-page-zoom@1.1.1` tarball 核对：`npm view dsh-page-zoom@1.1.1 dist.tarball dist.integrity --json`。

2. 对方 **插件 → 添加插件** 里填该 tgz 的**绝对路径**，例如 `C:\Users\someone\Downloads\dsh-page-zoom-1.1.1.tgz`。
3. 也可以把源码发布包解压后的目录给对方填绝对路径（DSH 以 link 方式接入，适合作者远程排障）。运行插件本身不需要安装任何 npm 依赖。

## 装完怎么确认

- 插件页出现「**界面缩放 / Page zoom**」`v1.1.1`；详情页里的范围文案是 70%–200%。
- 按 `Ctrl + Alt + =` 可从 100% 逐级放大到 110%…200%；到 200% 后继续按不再变化。
- 按 `Ctrl + Alt + -` 缩小，按 `Ctrl + Alt + 0` 复位到 100%。
- **设置 → 通用设置 → 快捷键** 的「应用操作」分组中有「放大界面 / 缩小界面 / 重置界面缩放」三条，可改键。
- 刷新或重启后保留上次比例。200% 时检查插件页右上操作按钮、设置面板标题栏和关闭按钮、右侧栏分栏/全屏均为完整可见。
- 打开一个已有消息的活跃会话：右侧「环境」卡片应保持可见，底部输入区与卡片不重叠；在 110%–200% 间切换时均成立。

## 它做什么、不做什么

- 在文档根元素设置 CSS `zoom`，字号、间距、控件一起缩放；不是只改聊天字号，也不会联网。
- 只使用 `localStorage`（`dsh.pageZoom.v1`）保存比例；用浏览器访问回环 HTTP 地址时另写 cookie `dsh.pageZoom` 以便换端口后恢复。桌面 `dsh-app://app` 源只写 localStorage。
- 在 DSH 0.3.0-rc.3 上补偿四类高倍率宿主测量问题：插件页吸附页头被裁、右侧栏宽度超出网格轨道、设置弹窗被未缩放的 `100vh` 撑出屏幕、活跃会话「环境」停靠探针因 subpixel 宽度低于 1px 被误判无空间。100% 时这些补偿全部不生效。
- 停用或卸载插件时恢复 100%。

## 已知限制

- `Ctrl + =` 被产品内置的字号快捷键占用，整页缩放使用 `Ctrl + Alt` 组合。
- 非 100% 时侧边栏拖拽按鼠标像素移动，速度可能略有差异；非 100% 时插件页页头改为随内容滚动，回到 100% 恢复吸附。
- 200% 时有效布局宽度减半，部分按钮自然收成图标、部分设置项需要滚动；小窗口下可临时降到 150%/100% 操作。
- 浏览器端 Linux 的 `Ctrl + Alt` 默认键位会被产品拒绝，需要自己改键。

完整实测数据、问题前后对比与可复现步骤见仓库的 `docs/COMPAT-0.3.0-rc.3.md`。
