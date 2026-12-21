# Inkvoy 1.2.6 (Refactored)

Android 手机上的本机直连 AI 工作台：极简海洋动效 UI、本机直接运行（无需 586 MB 隔离镜像）、随时暂停即刻继续对话。

## v1.2.6 核心重构项

1. **本机直连运行环境（告别强制 586 MB 隔离镜像）**
   - `StudioRuntime.java` 默认采用本机直连模式（优先自动发现 Termux / 本机 Debian shell，回退至 Android 原生 `/system/bin/sh`），直接在工作区执行命令与读写文件，不再强制下载 586 MB 离线 PRoot 镜像。
   - 若设备已手动安装本机 Debian 根目录，仍自动兼容挂载。
2. **核心 Bug 彻底修复**
   - **暂停工具即刻继续对话**：`client.js` 在 `stop()` 时通过 `Promise.race` 立即中断等待、自动补全未完成 `tool_calls` 并解锁会话；`StudioRuntime.java` 改为向进程组发送 `SIGTERM` + 250ms 后 `SIGKILL`，取消等待由 20s 降至 <600ms。
   - **恢复交互式问答 (`ask_user`)**：`js/ui/questions.js` 直接挂载在活跃输入框上方，不再被旧版隐藏容器遮挡。
   - **修复对话易崩溃**：彻底移除旧版 220ms 全量重写 `innerHTML` 轮询与双重渲染，改为事件驱动 + `requestAnimationFrame` + 按轮次增量 DOM 更新。
   - **修复频繁断连/请求错误**：`ProviderGateway.java` 读超时提升至 120s、支持安全 HTTPS 重定向、修复 SSE `[DONE]` 边界解析并标记可重试状态码；`providers.js` 新增指数退避自动重连（1s / 2.5s / 5s）。
3. **全新极简海洋动效 UI**
   - 推倒重做单一极简样式 `js/ui/ocean.css`（~27 KB，替代旧版 32 个堆叠 CSS 280 KB）与 10 个清晰前端模块。
   - 零 Emoji、零霓虹配色、柔和浅/深双色海洋动态背景、全套重绘线性 SVG 图标、执行时自动展开/完成后自动收起的工作流卡片、零依赖轻量语法高亮、对话产物汇总卡片、网站链接富卡片、升级版文件管理（面包屑/搜索/高亮预览/编辑/新建目录/删除）。
4. **安装包与仓库极致瘦身**
   - 删除 984 KB 废弃 `companion.png`、168 KB `Geist.ttf`、`highlight.js`（~800 KB）、`motion`、`@radix-ui/colors` 及 15 MB+ 历史截图与过期脚本。

## 本地构建步骤

```bash
# 1. 安装精简后的前端依赖并构建轻量资产
npm install
npm run build:assets

# 2. 运行自动化验证测试
npm test

# 3. 构建 Android APK（需本地已配置 Android SDK & JDK 17）
pwsh scripts/build-apk.ps1
```
