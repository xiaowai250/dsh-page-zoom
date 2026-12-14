# 给别人装 dsh-page-zoom（1.0.2）

一句话：对方在 DSH 里打开 **插件 → 添加插件**，填 `dsh-page-zoom`，装完 `Ctrl+Alt+=` 立刻生效，不用重启。

前置：对方的 DSH 满足 `engines.dsh >= 0.2.0-0`（本插件在 Desktop 0.2.2-rc.5 与 0.3.0-rc.1 上实测）。
版本不够时 DSH 的兼容检查会拦下安装，不会装坏。

---

## 方式一（推荐）：从 npm 装 —— 以后能收到更新提示

1. 侧边栏 **插件** → 右上 **＋ 添加插件**
2. 输入框填包名，二选一：
   - `dsh-page-zoom` —— 跟随最新版（推荐）
   - `dsh-page-zoom@1.0.3` —— 钉死版本
3. 安装 → 列表里出现「**界面缩放 / Page zoom** v1.0.2」，开关自动打开
4. 以后作者发新版，这个页面顶部会出现「**1 个插件可更新**」，点进去能看到
   `从旧版更新到新版`、逐步进度，安装失败会自动回滚到旧版

安装来源保持默认的「**默认安装源**」就行：DSH 会同时探测
`registry.npmjs.org` 和 `registry.npmmirror.com`，谁快用谁 —— 国内网络会自动走 npmmirror，
不需要手动改 registry。

---

## 方式二：插件市场里点一下

**插件市场（Discover）** → 添加索引：

```
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json
```

索引不通时换同样路径的镜像：
`https://gcore.jsdelivr.net/…`、`https://fastly.jsdelivr.net/…`、
`https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json`

找到「界面缩放 / Page zoom」→ **Install**。这条的源就是 npm，所以同样有更新提示。

---

## 方式三：npm registry 不通时，用预打包 tgz

**添加插件** 里填下面任意一条，都是同一个文件（10708 字节，
SHA256 `C42F5A17491EDD13635FA1F764BA61075CB8FA735EC9CE3C3B59DE314B4DC479`），
不经过 Git、不经过 GitHub 页面，第一个不通就换下一个：

| 镜像 | 直链 |
| --- | --- |
| gcore.jsdelivr.net | `https://gcore.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.3.tgz` |
| cdn.jsdelivr.net | `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.3.tgz` |
| fastly.jsdelivr.net | `https://fastly.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.3.tgz` |
| cdn.statically.io | `https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.3.tgz` |
| gh-proxy.com | `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.3.tgz` |

> tgz / 本地目录 / `link:` 这三种装法**不会**提示更新，要更新就重新装一次。
> 想要更新提示，用方式一或方式二。

---

## 方式四：对方没网 / 不方便联网

1. 把仓库里的 `dist/dsh-page-zoom-1.0.3.tgz` 拷给对方（U 盘、内网共享均可），
   校验：`certutil -hashfile dsh-page-zoom-1.0.3.tgz SHA256`
   → 应为 `C42F5A17491EDD13635FA1F764BA61075CB8FA735EC9CE3C3B59DE314B4DC479`
2. 对方 **添加插件** 里填这个 `.tgz` 的**绝对路径**，例如
   `C:\Users\someone\Downloads\dsh-page-zoom-1.0.3.tgz`
3. 也可以直接拷**整个源码目录**（去掉 `node_modules`、`.git`），填目录绝对路径 ——
   DSH 以 link 方式接入，改代码即时生效，适合让对方帮着调。

tgz 里只有 10 个文件，运行期不需要任何 npm 依赖：
`index.js`、`client.js`、`cordis.patch.yml`、`package.json`、`locale/{zh,en}.json`、
`docs/DETAIL.md`、`icon.svg`、`README.md`、`LICENSE`。

---

## 装完怎么确认

- 插件页看到「界面缩放 / Page zoom」，版本 `v1.0.2`，开关为开
- 按两次 `Ctrl + Alt + =`，整页（字号+间距+控件）明显变大；`Ctrl + Alt + 0` 回到 100%
- **设置 → 通用设置 → 快捷键** 里，分组「应用操作」有三条：放大一级 / 缩小一级 / 恢复到 100%，可改键

## 它做什么、不做什么

- 只在 `<html>` 上加 CSS `zoom`，布局视口随之按比例划分，页面仍然填满窗口
- **不联网**：`client.js` 里没有任何 `fetch` / `XMLHttpRequest` / `WebSocket` / 外部 URL
- 只用 `localStorage` 存比例；用浏览器打开回环地址时额外写一条 cookie `dsh.pageZoom`
  （cookie 忽略端口，重启后端口变了也能读回）。桌面端页面源固定 `dsh-app://app`，只走 localStorage
- 停用或卸载插件会自动把缩放复位到 100%

## 已知限制

- `Ctrl + =` 被产品内置的字号快捷键占用，所以整页缩放用 `Ctrl + Alt` 组合
- Linux 浏览器端的默认键位会被产品拒绝（`primary+alt`），需要自己在「设置 → 通用设置 → 快捷键」里改
- `tgz` / 本地目录 / `link:` 安装没有更新提示，这是 DSH 插件管理器的来源判定，不是插件缺陷

## 卸载

插件 → 点该插件 → **卸载**。卸载会自动恢复 100%。
