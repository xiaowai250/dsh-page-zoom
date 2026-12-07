# 把这个插件放到线上（发布 runbook）

目标：别人在自己机器上的 DeepSeek Harness 里，**Plugins → Discover** 或 **Add plugin** 填一行就能装上 `dsh-page-zoom`。

分两件事，互相独立：

| 层 | 作用 | 载体 |
| --- | --- | --- |
| **包** | 别人真正下载的代码 | npm registry（或 GitHub git 源） |
| **索引** | Discover 里能搜到、点 Install 的那张卡片 | 一个公开的 `index.json`（format 1） |

包不发布，索引里的条目装了也会 404；索引不发布，别人只能手打包名。两个都做完，才算“线上能用”。

---

## 0. 前置

- GitHub 账号（仓库公开）
- npm 账号（`npm login`）——只在走 npm 源时需要
- 本机已有 `git`、`npm`、`node`

先把仓库占位符换成你的 GitHub 用户名或组织名：

```powershell
cd dsh-page-zoom
$u = 'xiaowai250'
Get-ChildItem -Recurse -File -Include *.json,*.md,*.mjs |
  ForEach-Object {
    $t = [IO.File]::ReadAllText($_.FullName)
    if ($t.Contains('xiaowai250')) {
      [IO.File]::WriteAllText($_.FullName, $t.Replace('xiaowai250', $u), [Text.UTF8Encoding]::new($false))
      "patched: $($_.Name)"
    }
  }
```

改完自查：

```powershell
node scripts/validate-market.mjs market/index.json
npm pack --dry-run
```

打包清单应只有 10 个文件：`index.js client.js cordis.patch.yml package.json README.md LICENSE icon.svg docs/DETAIL.md locale/en.json locale/zh.json`。
`market/`、`scripts/`、`.gitignore` 不进包（`files` 控制），这是对的。

---

## 1. 建仓库并推送

```powershell
cd dsh-page-zoom
git init -b main
git add -A
git commit -m "dsh-page-zoom 1.0.0"
git remote add origin https://github.com/xiaowai250/dsh-page-zoom.git
git push -u origin main
```

仓库根目录就是包根目录，所以后面 git 安装可以用 `#path:` 省略（默认仓库根）。

---

## 2. 发布到 npm

```powershell
cd dsh-page-zoom
npm login                     # 浏览器授权，只需一次
npm publish                   # publishConfig.access=public 已写好，无需 --access
```

核对线上确实存在（这一步才是“发布成功”的证据，不是 exit code）：

```powershell
npm view dsh-page-zoom version dist.tarball
npm view dsh-page-zoom engines
```

应输出 `1.0.0`、`https://registry.npmjs.org/dsh-page-zoom/-/dsh-page-zoom-1.0.0.tgz`、`{ dsh: '>=0.2.0-0' }`。
包名在发布前已确认未被占用；若之后改名，`package.json` 的 `name`、`cordis.patch.yml` 的 `name`、索引的 `name` 三处必须同步。

---

## 3. 发布索引（Discover 卡片）

索引文件是 `market/index.json`，已经被 DSH 的官方校验器 `parseMarketIndex` 验证通过。它必须放在**公网可直接 GET、且不依赖重定向**的地址上（DSH 拒绝跟随重定向）。

推荐：跟着仓库走，用 raw 地址。已在仓库 `main` 分支上的文件地址就是：

```
https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json
```

确认（必须 200 且 body 是那段 JSON，不是 HTML）：

```powershell
(Invoke-WebRequest 'https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json' -UseBasicParsing).Content.Substring(0,120)
```

备选托管：GitHub Pages（加 `.nojekyll`）、Cloudflare Pages、任意静态对象存储、Gist 的 raw 链接（`gist.githubusercontent.com/.../raw/index.json`）。
不要用 `github.com/.../blob/...`（返回 HTML），也不要用会 301 的短链。

索引里 `versions[].source` 有两种写法，按你的发布方式选：

```jsonc
// A. 已发布到 npm（推荐）
{ "type": "npm" }
{ "type": "npm", "registry": "https://registry.npmmirror.com" }   // 指定镜像

// B. 不发 npm，直接从 GitHub 装（无需 npm 账号）
{
  "type": "git",
  "url": "https://github.com/xiaowai250/dsh-page-zoom",
  "commit": "0123456789abcdef0123456789abcdef01234567"   // 必须 40 位完整 commit SHA
}
```

git 源的 SHA 必须钉死；DSH 安装时会拼成 `git+https://...#<commit>` 交给 pnpm，分支名和短 SHA 都不行。

---

## 4. 别人怎么装（三选一）

1. **Discover**：Plugins → Discover → 添加索引 URL → 找到「界面缩放 / Page zoom」→ Install。
2. **Add plugin**：Plugins → Add plugin，填 `dsh-page-zoom`（或 `dsh-page-zoom@1.0.0` 锁版本）。
3. **免 npm**：Add plugin 填 `github:xiaowai250/dsh-page-zoom`,或
   `git+https://github.com/xiaowai250/dsh-page-zoom.git#<commit>`。

装完在 Plugins 列表里能看到标题、描述、详情页和图标；快捷键 `Ctrl+Alt+=` 立刻生效（Host 半为空实现，能力全在 Client 半，无需重启进程）。

---

## 5. 版本升级流程

改代码 → 提版本 → 依次做：

```powershell
cd dsh-page-zoom
npm version patch            # 或 minor / major，自动改 package.json 并打 tag
node scripts/bump-market.mjs --source npm     # 索引里插入新版本（git 源则 --source git）
npm publish
git add -A; git commit -m "1.0.1"; git push --follow-tags
```

顺序很重要：**先 `npm publish`，再推送索引**。反过来会出现「索引指向的版本在 registry 里还不存在」，安装直接失败。

注意两点：
- `scripts/bump-market.mjs` 会用当前时间写 `publishTimestamp`，并按语义化版本重排 `versions`（新的在前）。
- 已在用户机器上装的副本，**registry 源的**可以在 Plugins 页点 Update 升到新版本；**git 源 + 固定 commit 的**只在索引条目 submit 更新时被识别为可更新，其它来源（本地目录、分支）只能卸载重装。

---

## 6. 发布前检查清单

- [ ] `node scripts/validate-market.mjs market/index.json` → `OK`
- [ ] `npm pack --dry-run` → 10 个文件，无 `market/`、`scripts/`、`.env`
- [ ] `npm view dsh-page-zoom version` → 与 `package.json` 一致
- [ ] 索引 URL `Invoke-WebRequest` → 200 + JSON
- [ ] 图标 URL `Invoke-WebRequest` → 200 + `image/svg+xml`（≤ 256 KiB）
- [ ] 干净环境实测：另一台机器 / 另一个 profile 里从 Discover 装一次，插件行显示标题/描述/详情/图标，`Ctrl+Alt+=` 生效
- [ ] 卸载后界面回到 100%（`ctx.effect` 的 cleanup 已验证）

## 7. 撤回

```powershell
npm deprecate dsh-page-zoom@1.0.0 "broken, use 1.0.1"   # 软撤回，推荐
npm unpublish dsh-page-zoom@1.0.0                        # 72 小时内可硬删
```

索引里删掉该 `versions[]` 条目即可让 Discover 不再提供它；已安装的副本不受影响。
