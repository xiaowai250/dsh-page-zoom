# 转到其他电脑（安装 / 分发说明）

插件已经上线，别的电脑**不需要**这台机器上的任何东西，走公网装即可。
下面按「对方有没有网络」分成三种，任选其一。

---

## 0. 国内网络：先看这条

`github:` 开头的安装方式本质是 `git clone github.com`，国内大概率卡死或超时 —— 这不是插件的问题。
国内直接用 jsDelivr 直链，**不经过 Git、不经过 GitHub 页面**：

```
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz
```

填到 **Plugins → Add plugin**。下面这些直链都是同一个文件，**逐个实测过，SHA256 全部一致**
（`FF2E2251…88755`，说明镜像没有改动内容），按响应速度排序，第一个不通就换下一个：

| 镜像 | 实测延迟 | 直链 |
| --- | --- | --- |
| gcore.jsdelivr.net | 193 ms | `https://gcore.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz` |
| cdn.jsdelivr.net | 203 ms | `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz` |
| fastly.jsdelivr.net | 216 ms | `https://fastly.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz` |
| gh-proxy.com | 435 ms | `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.0.tgz` |
| ghfast.top | 1320 ms | `https://ghfast.top/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.0.tgz` |
| cdn.statically.io | 2065 ms | `https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.0.tgz` |

也可以用命令行装（不用点界面）：

```powershell
dsh plugin --profile desktop add "https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz"
```

---

## A. 对方有网络：一行装（推荐）

在对方电脑的 DSH 里，打开侧边栏 **Plugins → Add plugin**，按可用方式填一个：

| 方式 | 填什么 | 说明 |
| --- | --- | --- |
| jsDelivr 预打包 tgz（国内首选） | `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz` | 约 1.7 s，不经 Git |
| Git 源（默认分支，最新） | `github:xiaowai250/dsh-page-zoom` | 需能访问 github.com |
| Git 源（钉死版本） | `git+https://github.com/xiaowai250/dsh-page-zoom.git#773b4b766593514b2b5ddeacaab8322b6f840c8c` | 可复现，同样需能访问 GitHub |
| 市场索引 | 见 B | Discover 里点 Install |

装完在 Plugins 列表能看到「界面缩放 / Page zoom」，`Ctrl+Alt+=` 立即生效，不用重启。

> 前置条件：对方的 DSH 版本满足 `engines.dsh >= 0.2.0-0`（本插件在 0.2.2-rc.5 上验证）。
> 版本不够时安装会被 DSH 的兼容检查拦下，不会装坏。

## B. 想让对方在 Discover 里看到卡片

对方 **Plugins → Discover** → 添加索引地址（按上面镜像表换域名，路径固定）：

- `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json`
- `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json`

然后点「界面缩放 / Page zoom」这个条目的 Install。
索引里 `versions[0].source` 是钉死的 Git commit，所以**点 Install 会 clone github.com** ——
国内网络下这一步仍可能卡住。Discover 只用于“看见并确认这个插件存在”，
真正安装请用第 0 节的 tgz 直链。

## C. 对方没网 / 不方便拉 GitHub：拷文件

1. 把仓库里的 `dist/dsh-page-zoom-1.0.0.tgz` 拷到对方电脑（U 盘、内网共享都行）。
   文件 SHA256（校验一致才说明没拷坏）：

   ```
   FF2E2251730B27E2F021FE20A18D5952785C3FC2A390BD36935D31C32B388755
   ```

   校验命令：`certutil -hashfile dsh-page-zoom-1.0.0.tgz SHA256`

2. 对方在 **Plugins → Add plugin** 里填这个 `.tgz` 的**绝对路径**，例如
   `C:\Users\someone\Downloads\dsh-page-zoom-1.0.0.tgz`。

3. 也可以直接拷**整个源码目录**（去掉 `node_modules`、`.git`），填目录的绝对路径 —— 
   DSH 会以 link 方式接入，改代码即时生效，适合让对方帮你调。

tgz 里只有 10 个文件，运行期不需要 npm 依赖：`index.js`、`client.js`、`cordis.patch.yml`、
`package.json`、`locale/*.json`、`docs/DETAIL.md`、`icon.svg`、`README.md`、`LICENSE`。

---

## 迁移到另一台开发机（继续改这个插件）

```powershell
git clone https://github.com/xiaowai250/dsh-page-zoom.git
cd dsh-page-zoom
node scripts/validate-market.mjs market/index.json   # 需要 DSH 安装目录，见脚本顶部 DSH_DIR
```

改完 → `npm version patch` → `node scripts/bump-market.mjs --source git` → push → 
再推索引。完整流程见 [PUBLISH.md](PUBLISH.md)。

## 已验证过的三条链路

| 链路 | 结果 |
| --- | --- |
| `pnpm add git+https://…#773b4b7` | ✓ 8.1 s，装上 1.0.0 |
| `pnpm add <本地 .tgz>` | ✓ 1.3 s，10 个文件齐全 |
| `pnpm add <raw tgz URL>` | ✓ 见验证日志 |

## 常见问题

- **装完没反应**：确认装的是 web 端（`dsh.client.platform = web`），并且用的是主窗口；
  Desktop 与 Web 都支持，快捷键冲突时可在「快捷键速查」里改。
- **`Ctrl+=` 无效**：产品内置的字号快捷键占用了它，本插件用 `Ctrl+Alt` 组合键。
- **卸载后没恢复 100%**：停用插件会触发 `ctx.effect` 的 cleanup 自动复位；若手动删了文件，
  在控制台执行 `document.documentElement.style.removeProperty('zoom')` 并刷新。
