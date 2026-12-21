# Inkvoy

Android 手机上的本机直连 AI 工作台与开发终端（当前版本 **v1.3.5** / `versionCode 65`），无需 Root、无需下载 586 MB 隔离镜像，完整 APK 仅约 1.1 MB。

## 核心特性

- **Android 本机直连终端 (`HostToolchain`)**：自动通过 `/system/bin/linker64` 绕过 Android 13+ SELinux 限制，内置 `inkvoy_env`、`inkvoy_install_python`、`inkvoy_install_pkg`、`inkvoy_clean`、`inkvoy_migrate_toolchain` 工具链命令与 TLS 证书注入。
- **SOCKS5 (S5) / HTTP 代理与智能分流**：内置纯 Java 本地 HTTP→SOCKS5 中继器（`LocalSocksRelay`，支持远程 DNS 与认证），默认 **AI 请求直连大陆网络防超时**，同时 **内置浏览器（Chromium 原生代理接管）与终端工具走代理线路**。
- **多模型 API 与扩展生态**：兼容 OpenAI 格式接口、DeepSeek 网页/API 原生搜索与多家搜索服务；支持 HTTP / 本地 STDIO MCP 服务与 `SKILL.md` 技能包。
- **高危命令审核与项目引导**：支持「高危命令审核 / 免审核极速」双模式切换、5 组 AI 角色预设、全局附加提示词及项目根目录 `INKVOY.md` 自动加载。
- **Android 系统能力集成**：原生 Shizuku 授权、`LSPosed / LSPatch` 状态查看、按应用授权的无障碍操作、横屏自适应分栏与画中画小窗。
- **简洁交互与动效**：Gemini 风格陶瓷白单行输入框、加号 `+` 一/二/三级推拉菜单、斜杠快捷指令（`/`）、4 种可选动效 Toast、对话导出 Markdown 与官网版本/公告联动。

## 目录结构

```text
app/src/main/
  java/io/github/deepseekbridge/   # Android 原生运行时、HostToolchain、LocalSocksRelay、NetworkSettings、WebView 与 Shizuku 桥接
  assets/                          # 打包后的前端资源与 release-notes.json
js/
  client.js                        # AI 对话循环、系统提示词、上下文压缩与高危命令审核拦截
  preferences.js                   # 角色预设、自定义提示词、Toast 风格、审核策略与斜杠指令
  hub.js                           # 官网公告与版本更新同步
  ui/                              # studio.js / chat-view.js / settings-view.js / file-manager.js / ocean.css
scripts/
  build-apk.sh                     # Linux / Termux / macOS 一键构建并签名 APK
  build-apk.ps1                    # Windows PowerShell 构建脚本
  build-assets.mjs                 # esbuild 前端打包脚本
```

## 构建步骤（Termux / Linux / macOS）

依赖：Node.js、JDK 17+（编译目标 `--release 8`）、Android SDK（含 `build-tools` 与 `android-34/android.jar`）。

```bash
# 1. 安装前端构建依赖
npm install

# 2. 编译并签名 APK（建议使用固定签名密钥以便覆盖安装）
KEYSTORE_PATH=~/inkvoy-release.jks bash scripts/build-apk.sh
```

成品位于 `dist/inkvoy-latest.apk`（已签名，且内嵌 `assets/release-notes.json` 供官网自动解析）。

## 版本记录

完整演进记录见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

项目自有源码采用 [GPL-3.0](LICENSE) 许可，第三方组件声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
