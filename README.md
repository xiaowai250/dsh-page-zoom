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
- 比例保存在本机浏览器存储 `dsh.pageZoom.v1`，重启后仍然生效。
- 三个动作都出现在「快捷键速查」里，可在设置中改键。
- 卸载或停用插件时自动恢复 100%。

## 安装 / Install

**国内网络（推荐，不用 Git、不用 npm）** — **Plugins → Add plugin**，填这一条 jsDelivr 直链：

```
https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/dist/dsh-page-zoom-1.0.0.tgz
```

cdn.jsdelivr.net 不通时换镜像（路径不变，逐个实测可用、内容校验一致）：
`gcore.jsdelivr.net` / `fastly.jsdelivr.net`，
或代理形式 `https://gh-proxy.com/https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.0.tgz`、
`https://ghfast.top/…`、`https://cdn.statically.io/gh/xiaowai250/dsh-page-zoom/main/dist/dsh-page-zoom-1.0.0.tgz`。

其他方式：

1. **从 npm 安装** — **Plugins → Add plugin** 填 `dsh-page-zoom`（或 `dsh-page-zoom@1.0.0`）。
   包发布到 npm 后，国内会自动走 `registry.npmmirror.com` 镜像。
2. **从插件市场索引安装** — **Plugins → Discover** 添加索引
   `https://cdn.jsdelivr.net/gh/xiaowai250/dsh-page-zoom@main/market/index.json`，
   然后点该条目的 Install（注意：索引条目指向 Git 源，点安装会 clone github.com，国内可能慢；
   网络条件一般时优先用上面的 tgz 直链）。
3. **从 Git 源安装** — 填 `github:xiaowai250/dsh-page-zoom`，或钉死 commit：
   `git+https://github.com/xiaowai250/dsh-page-zoom.git#773b4b766593514b2b5ddeacaab8322b6f840c8c`。
4. **离线** — 下载仓库里的 `dist/dsh-page-zoom-1.0.0.tgz`，Add plugin 里填它的绝对路径。

安装完成后快捷键立即生效，无需重启（Host 侧为空实现，能力全部在 Client 半）。

## 已知限制 / Known limitations

- `Ctrl` + `=` 已被产品内置的字号快捷键占用（固定绑定），所以整页缩放使用 `Ctrl` + `Alt` 组合键。
- 侧边栏拖拽按鼠标像素移动，缩放不为 100% 时拖拽速度与光标会有轻微差异。
- 非 100% 时「插件」等页面的页头不再吸附在顶部（页面用 `getBoundingClientRect()` 量出页头位置再写回 CSS，
  缩放会二次缩放这些绝对定位值，导致裁切），回到 100% 后恢复。
- 只在主窗口生效。

## 工作原理 / How it works

`client.js` 通过 `window.__ModuleLoader__.load` 注册 Client 模块，向 `shortcuts` 与 `locale` 注册三个命令与中英文文案，
把缩放比例写到文档根元素的 `zoom`。非 100% 时在根元素加 `data-page-zoom` 并注入一段样式，
把「量出来再写回」的吸附页头退回普通布局，避免右侧按钮被 `clip-path` 裁掉。

## 兼容性 / Compatibility

- `engines.dsh`: `>=0.2.0-0`（在 0.2.2-rc.5 上开发与验证）。
- 无运行时依赖：Client 半注入 `@deepseek-ai/dsh-client-shortcuts` 与 `@deepseek-ai/dsh-client-locale`，
  两者随 DSH 安装提供，因此包内不声明依赖。

## License

[MIT](LICENSE) © 2026 YG
