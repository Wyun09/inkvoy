## v1.4.1 (versionCode 71)
- **解除聊天记录体积与会话数硬限制 (`js/client.js` + `BridgeRuntime.java` + `EncryptedStateStore.java`)**：
  - 移除 `js/client.js` 中 `3,000,000` 字符（3MB）保存上限，避免长会话中途弹出「聊天记录无法安全保存，请先导出或清理旧会话。任务已暂停」。
  - 移除 `BridgeRuntime.saveLocalState` 与 `EncryptedStateStore` 的 `24MB` 体积上限，以及 `32`/`48` 个会话数量截断限制。

## v1.4.0 (versionCode 70)
- **Phone-Use 与无头虚拟屏省流量引擎 (`VirtualDisplayDaemon.java` + `VirtualDisplayController.java` + `StudioRuntime.java`)**：
  - 无头虚拟副屏新增 `SHOT_OPT` 命令：本地自适应缩放（默认长边 `720px`）、JPEG 压缩（`quality=68`）与 `16×16` RGB 感知指纹差分去重（帧差异 `< 1.2%` 自动跳过重复传图并返回 `unchanged: true`、`framesSkipped`、`bytesSaved`）。
  - Phone-Use (`app_control`) 主屏截屏在 `StudioRuntime.attachAppCapture` 中同步接入 16×16 差分去重与自适应 JPEG 压缩，支持 `data_saver` / `force_full` / `max_edge` / `quality` 参数。
- **零依赖本地网页提纯引擎 (`js/web-distill.js` + `js/entry.js`)**：
  - 在 `browser`、`web_search`、`web_fetch` 返回给模型前自动剥离 `<script>`/`<style>`/`<svg>`/`<nav>`/`<footer>` 与常见 Cookie/登录噪点行，转为紧凑 Markdown 并去重。
- **设置面板开关 (`js/preferences.js` + `js/ui/settings-template.js` + `js/ui/settings-view.js`)**：
  - `设置 → 对话与上下文` 新增「省流量与省 Token 引擎」开关（默认开启）。

## v1.3.9 (versionCode 69)
- **无头虚拟副屏截屏全链路打通 (`VirtualDisplayDaemon.java` + `VirtualDisplayController.java`)**：
  - 新增 `SHOT_B64` 本地回环 IPC 协议，由 App 进程直接接收并写入私有 `cache/app-captures`，彻底消除 uid 2000 跨用户 `cp` 写入私有目录的 `Permission denied` 问题。

## v1.3.8 (versionCode 68)
- **修复无头虚拟副屏创建权限与包名校验 (`VirtualDisplayDaemon.java`)**：
  - 在 Shizuku (uid 2000) 进程内通过 `createPackageContext("com.android.shell")` + `mOpPackageName` 对齐调用者包名，解决 `SecurityException: packageName must match the calling uid`。
  - 移除需要 `CAPTURE_VIDEO_OUTPUT` 的 `VIRTUAL_DISPLAY_FLAG_PUBLIC`，改用非公开 `OWN_CONTENT_ONLY` 标志位阶梯回退（对齐 `scrcpy --new-display` 行为）并输出每次尝试的详细诊断信息。

## v1.3.7 (versionCode 67)
- **工作区文件管理全面重构 (`js/ui/file-manager.js`)**：
  - 彻底移除原生 `prompt()` / `confirm()`，替换为陶瓷白内联输入与确认面板。
  - 新增原生图片预览、Markdown 渲染/源码/编辑三态切换（含离线公式与表格）、ZIP 压缩包目录预览与一键防路径穿越安全解压（`file.zip_list` / `file.unzip`）。
  - 新增重命名、按名称/修改时间/大小排序、多选批量删除、一键复制路径/全文、代码页内查找与实时行数/未保存状态栏。
- **Shizuku 无头虚拟副屏重写 (`VirtualDisplayDaemon.java` + `VirtualDisplayController.java`)**：
  - 修复 Android 13+ 上 `screencap -d <logicalDisplayId>` 仅接受物理屏 ID 导致 0 字节失败的问题，改为 Shizuku `app_process` 守护进程驱动真正无头 `VirtualDisplay` + `ImageReader` Surface 直接取帧，主屏零悬浮小窗遮挡。
  - `virtual_display launch` 新增启动后 500ms `dumpsys activity activities` 存活校验，捕获 ColorOS `onTaskRemoved` 不再误报成功。

## v1.3.6 (versionCode 66)
- **多角色模型路由与 Key 池轮询**：新增快速/压缩模型、视觉/控屏模型与容灾备用模型路由；API Key 支持英文逗号分隔多 Key 轮询与 429 自动冷却。
- **独立视觉控屏子代理 (`ui_subagent`)**：Phone-Use 多步截屏与操作在隔离上下文中执行，不再膨胀主会话上下文。
- **全局悬浮 HUD 与默认助手入口 (`ACTION_ASSIST`)**：可拖动陶瓷白状态胶囊，支持实时动作提示、一键「看屏指令」「返回」「急停」与系统长按唤起。
- **零依赖原生 V8 JS 插件与钩子运行时 (`js/plugin-runtime.js`)**：单文件 `.js` 导出 `tools` 与 `beforeTool`/`afterTool` 钩子，直接在 WebView V8 运行。
- **轻量自动化规则 (`js/automations.js`)**：支持手动、定时周期与系统通知关键词自动触发 Agent 执行。
- **Shizuku 无头虚拟屏 (`VirtualDisplayController` / `virtual_display`)**：后台副屏启动应用、`screencap -d <id>` 截屏与 `input -d <id>` 注入，不抢占主屏。
- **跨平台桌面宿主 (`desktop/server.mjs`)**：零第三方依赖 Node.js 桌面服务，直接复用 Inkvoy UI 并桥接本地文件、Shell 与 Git。

# Changelog

## v1.3.5 (2026-12-21 · versionCode 65)

- **LaTeX 漏网命令补全**：新增 `\boxed` / `\fbox`、全套 `\bigl`/`\bigr`/`\Bigl`/`\Bigr`/`\biggl`/`\biggr`/`\middle` 括号修饰符，以及 `\overset`、`\underset`、`\xrightarrow`、`\substack`、`\textcolor`、`\cancel`、`\phantom` 等高频命令支持。
- **修复长公式左端裁切**：将 `.math-block` 从 flex 居中改为安全内联居中（`.m-block-inner`），超宽公式可完整横向滑动查看。

## v1.3.4 (2026-12-21 · versionCode 64)

- **离线结构化 LaTeX 公式渲染**：新增 `js/ui/chat-math.js`，零外部依赖实现行内 `\(...\)` / `$...$` 与块级 `\[...\]` / `$$...$$` 数学公式结构化渲染，支持分式、根号、上下标、求和/积分上下限、矩阵/分段函数、希腊字母与向量修饰。
- **修复紧邻正文 Markdown 表格未渲染**：修正 `chat-markdown.js` 段落扫描循环，正文后无空行直接跟 `|---|---|` 表格时可正常渲染为结构化表格，并让流式输出渐变避开公式节点。

## v1.3.3 (2026-12-21 · versionCode 63)

- **修复一键智能压缩**：修复 `+` 菜单中「一键智能压缩」因 `closeToolsMenu()` 未定义导致点击无反应的 Bug（改为 `closeToolPop()`）。
- **Phone-Use SoM 视觉编号定位与高危拦截**：`AppControlService` 新增 `som_screenshot`（在截屏上叠加 `[1..N]` 控件编号，并在无障碍树不足的 Flutter/WebView/Canvas 界面自动切换 4x6 坐标网格），支持按 `mark` 编号点击/长按/输入，并内置支付、转账、删除、卸载等敏感动作确认拦截。
- **系统通知流与验证码自动提取**：新增 `NotificationBridgeService` 与 `device_notifications` 工具（`status` / `list` / `latest_otp`），在「设置 → App 操控」页新增通知使用权状态检测与系统授权跳转。
- **AI 浏览器界面重构**：重做 `#page-computer` 与 `#page-browser` 为纯陶瓷白单行顶栏 + 全屏视口 + 底部导航坞（后退/前进/刷新/AI 分析此页/DevTools/更多工具），展开面板自动同步原生 WebView 尺寸。

## v1.3.2 (versionCode 62) — 2026-12-21
- **通知栏实时进度与完工/待确认提醒**：升级 `BridgeService` 与 `BridgeRuntime.reportTaskProgress`，实时显示当前步数、执行工具与耗时，提供通知栏「停止任务」按钮，任务结束或需用户确认时弹出提醒。
- **一键智能压缩上下文 + 多模型容灾切换**：加号菜单新增「一键智能压缩」；`js/providers.js` 与模型设置页新增「容灾备用模型」，主模型限流或超时重试耗尽后自动切换。
- **工作区内置轻量 Git 面板 (`js/ui/git-panel.js`)**：支持状态解析、展开行级 Diff、单文件/全部暂存、AI 自动生成提交说明、`commit` / `pull` / `push`、分支切换与一键初始化仓库。

## v1.3.1 (versionCode 61) — 2026-12-21
- **修复长会话与流式输出不回显**：补齐 `js/ui/chat-markdown.js` 对 `renderCodeLines` 与 `applyTrailingGradient` 的导出以及 `js/ui/chat-view.js` 的导入，修复含 Diff 卡片的长会话渲染中断问题。
- **超长会话存储扩容**：将 `EncryptedStateStore` / `BridgeRuntime` 本地会话存储上限从 4 MB 提升至 24 MB，并加固 `LocalState` 防止单次超限锁死。

## v1.3.0 (versionCode 60) — 2026-12-21
- **修复侧边栏「导入」按钮点击无响应**：修正 `js/ui/studio.js` 中 `uiAction('import-chat')` 误写为未定义标识符的问题（改为 `uiAct('import-chat')`），并补齐导入完成后的应用内 Toast 提示。

## v1.2.9 (versionCode 59) — 2026-12-21
- **一键导入 / 恢复 JSON 会话**：侧边栏顶部与「设置 → 会话与数据」新增一键导入 JSON 会话，调用原生文件选择器读取并自动创建到侧边栏，兼容单会话导出、多会话备份及纯消息数组格式。
- **顶栏清爽排版**：移除顶栏遮挡标题的 Token 徽章并放宽标题宽度（上下文与 Token 统计仍在 `+` 菜单上下文面板查看）。

## v1.2.8 (versionCode 58) — 2026-12-20
- **CI 与测试全绿修复**：修复 `client.test.mjs` 会话路径隔离与 durable 保存断言、`providers.test.mjs` 工具校验文案正则、以及无 Playwright 环境下 `core-browser`/`core-dom-text` DOM 夹具的优雅跳过；锚定会话级时间前缀以稳定长对话复用。
- **XSS 安全审计与加固**：新增 `js/ui/sanitize.js`（`escapeHtml` / `safeUrl` / `sanitizeHtml`），加固 Markdown 链接与流式 DOM 同步，新增 `test/xss-security.test.mjs` 回归测试。
- **大单体文件模块化拆分**：从 `settings-view.js`、`studio.js`、`chat-view.js`、`client.js` 与 `ComputerBrowser.java` 拆出独立模板/渲染/工具声明/路径隔离/辅助模块。
- **构建、打包与发版治理**：加固 `scripts/build-apk.sh`（POSIX 兼容、严格签名保护、SHA-256 摘要、可选 Download 拷贝）；新增 `scripts/verify-version-sync.mjs`、`scripts/pack-release.mjs`、`app/src/main/jniLibs/PROVENANCE.md` 与 GitHub Actions `v*` Tag 自动创建 Release。

## v1.2.7 (versionCode 57) — 2026-12-20
- **工作区会话子路径隔离**：每个会话自动分配 `$WORKSPACE/sessions/s-<id>` 独立子目录，默认读写与终端 `cwd` 均落在该目录，共享同一根目录，跨会话 (`../`) 与根目录 (`/workspace/...`) 无缝访问。
- **工作区陶瓷白 UI 重构**：三视图切换（当前会话 / 根目录 / 本机工具链）、面包屑导航、实时过滤、代码高亮预览与编辑、一键 `@引用`、以及可视化本机工具链管理面板（`inkvoy_env` / `inkvoy_install_python` / `inkvoy_install_pkg` / `inkvoy_clean` / `inkvoy_migrate_toolchain`）。
- **Plan / Act 双阶段模式 + AGENTS.md + 自定义斜杠指令**：顶栏与 `+` 菜单一键切换只读规划 (`Plan`) 与执行 (`Act`)，支持 `/plan` `/act`、自动加载 `AGENTS.md` / `INKVOY.md`，设置页支持增删自定义 `/` 指令。
- **AI 代码编辑可视化 Diff 与检查点 (`/undo`)**：每次 `write_file` 前自动快照，聊天内展示 `+N / -M` 变更卡片、可展开 Diff、单文件撤回、本轮一键回退及 `/undo` 撤回上一轮修改与对话。
- **内置开发浏览器轻量 DevTools**：`ComputerBrowser` 原生捕获 `Console` 日志/未捕获异常与 `fetch`/`XHR` 请求，底部抽屉支持「一键发给 AI 排查」。

All notable changes to **Inkvoy** (Android Host-Direct Lite series, `v1.0.0` – `v1.3.2`) are documented below.

---

## v1.2.6 (versionCode 56) — 2026-12-20
- **设置页交互反馈修复**：修复设置页中保存 S5 代理、测试连通性、切换 Toast 风格、审核模式、项目引导开关与官网同步时无提示的问题，保存代理后实时回显 Chromium 原生接管状态与分流状态。

## v1.2.5 (versionCode 55) — 2026-12-20
- **内置浏览器 Chromium 原生 S5 代理接管**：在主线程通过 WebView APK 类加载器调用 `AwProxyController.setProxyOverride`（附 `SupportLibReflectionUtil` 兜底），接管内置浏览器全部 GET / POST / WebSocket 流量走本地 HTTP→SOCKS5 中继，同时将 `localhost`、`127.0.0.1`、`*.deepseek.com` 加入绕过列表确保 AI 直连不超时；拦截回退模式下主页面代理失败时明确提示 502 错误，不再静默回落直连。
- **Gemini 风格陶瓷白单行输入框**：重构为 `[ + ] [ 纯净空白输入框 ] [ ↑ ]` 单行横向胶囊，纯陶瓷白表面 + 0.5px 极淡描边 + 宽幅漫反射投影，零占位字、零塑料光感。
- **加号 `+` 一/二/三级推拉菜单**：重构扁平长列表为 4 大类一级入口（添加与快捷指令 / 模式与思考 / 工作区与浏览器 / 会话与上下文），支持二级与三级（思考强度、命令审核策略）方向推拉弹簧动效。

## v1.2.4 (versionCode 54) — 2026-12-19
- **代理切换与公告下载修复**：修复设置页「代理与分流」点击 S5 / HTTP 协议无响应的问题；修复官网公告弹窗点击「下载 APK」无响应的问题并自动补全完整下载链接。

## v1.2.3 (versionCode 53) — 2026-12-19
- **SOCKS5 (S5) / HTTP 代理与智能分流**：内置纯 Java 本地 HTTP→SOCKS5 中继器（`LocalSocksRelay`，支持 RFC 1928/1929 远程 DNS 与可选用户名密码认证）；默认开启「AI 请求直连大陆网络」+「内置浏览器与终端工具走代理」。
- **公告弹窗对齐修复**：主操作按钮全宽居中、次操作按钮严格两列等宽，长行文本强制换行，彻底消除按钮溢出与右侧截断。

## v1.2.2 (versionCode 52) — 2026-12-19
- **AI 系统提示词全面升级**：移除旧版 PRoot/Debian 描述，完整注入 Android 13 本机 `host-env`、`linker64` 自动代理、`$WORKSPACE`/`$PREFIX`/TLS 证书及 `inkvoy_*` 内置工具链命令。
- **高危命令审核双模式**：支持「高危命令审核模式」（执行 `rm -rf`、强制 Git 重置、Shizuku 特权命令等前弹窗确认，可选拒绝 / 允许一次 / 本会话免审）与「免审核极速模式」自由切换。
- **AI 角色预设、附加提示词与项目 `INKVOY.md`**：内置 5 组模式预设、全局附加系统提示词，以及项目根目录 `INKVOY.md` / `.inkvoy.md` 自动读取。
- **斜杠快捷指令、Token 统计与导出**：输入 `/` 触发 `/env`、`/fix`、`/review`、`/clean`、`/doc`、`/summary`；顶部显示会话 Token 统计；支持一键导出对话 Markdown；本机终端新增工具链快捷操作栏。
- **多风格动效 Toast 与全站动效升级**：新增 4 种 Toast 风格（纯白质感 / 毛玻璃 / 半透明轻雾 / 语义胶囊）并支持实时预览；升级设置页推拉转场、底部 Tab 栏与浮层弹簧动效。

## v1.2.1 (versionCode 51) — 2026-12-19
- **Android 13 本机运行环境与工具链彻底修复 (`HostToolchain.java`)**：
  - 绕过 Android 13+ SELinux `app_data_file` 限制：通过 `host-env/env.sh` 自动为 `.termux/bin` 二进制生成 `/system/bin/linker64` POSIX 代理函数，终端与 STDIO MCP 均可直接运行 `node`、`npm`、`npx`、`python3`、`git`、`curl`。
  - 自动注入 `PREFIX`、`WORKSPACE`、`HOME`、`TMPDIR`、`SSL_CERT_FILE`、`NODE_EXTRA_CA_CERTS`、`CURL_CA_BUNDLE`、`npm_config_script_shell=/system/bin/sh`，并自动补齐 `libbz2.so.1.0` 软链与 MCP `/workspace` 路径映射。
  - 内置 `inkvoy_env`、`inkvoy_install_python`、`inkvoy_install_pkg`、`inkvoy_clean`、`inkvoy_migrate_toolchain` 命令。
- **安装包内置更新日志**：新增 `app/src/main/assets/release-notes.json`，配合官网自动校验签名并拉取更新日志。
- **构建脚本强化**：`scripts/build-apk.sh` 自动清理未签名中间包、复用 `node_modules/esbuild` 并输出统一 `dist/inkvoy-latest.apk`。

## v1.2.0 (versionCode 50) — 2026-12-18
- **官网联动与公告系统 (`js/hub.js`)**：接入官网 `/api/version.json` 与 `/api/announcement.json`，支持启动检测新版本、公告条展示、公告详情弹窗与设置页手动同步。
- **横屏分栏与画中画 (PiP)**：横屏自动展开侧边会话栏；画中画模式切换精简输出视图便于后台观察长任务。

## v1.1.0 — 2026-12-16
- **Android 系统级扩展**：集成原生 Shizuku Binder IPC 授权与 `shizuku_shell` 工具、LSPosed / LSPatch 状态与模块检测（`lsposed_status`）、按应用授权的无障碍控制（`app_control`）。
- **MCP 与 Skill 扩展生态**：支持 HTTP 与本地 STDIO MCP 服务接入、`SKILL.md` 技能导入与创造模式直接生成启用插件。
- **多模型 API 与联网搜索**：支持 OpenAI 兼容自定义接口、DeepSeek 原生联网搜索及 Tavily / Bocha / Brave / Serper 独立搜索配置；支持思考强度调节与上下文自动压缩/恢复。

## v1.0.0 — 2026-12-05
- **本机直连轻量架构**：告别 586 MB 强制 PRoot/Debian 镜像，改为 Android 本机直连终端与轻量前端打包（APK ~1.1 MB）。
- **核心稳定性重构**：`stop()` 即时中断工具并补全未完成 `tool_calls`、恢复 `ask_user` 交互问答、改为事件驱动增量渲染消除长对话卡顿、增强 `ProviderGateway` 超时与指数退避重连。
- **极简界面与文件管理**：纯白/深色双主题、零依赖语法高亮、文件浏览/搜索/编辑与改动历史对比撤回。
