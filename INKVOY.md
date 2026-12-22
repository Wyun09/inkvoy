# INKVOY.md — Inkvoy 项目指南

> 当前版本：**1.4.1**（versionCode 71）· Android 8.0+（minSdk 26 / targetSdk 35）· arm64-v8a · GPL-3.0-only

Inkvoy 是运行在 Android 手机上的「本机直连」AI 工作台：Java WebView 壳 + 无框架 ESM 前端 + 本地 Loopback HTTP 桥，直接使用 `/system/bin/sh` 与手机工具链（无需 586 MB PRoot/Debian 镜像）。

## 项目架构

```
app/src/main/
  java/io/github/deepseekbridge/   Android 壳（36 个 Java 文件）
  java/com/termux/terminal/JNI.java
  cpp/                             原生源码（studio.c / termux.c）
  jniLibs/arm64-v8a/*.so           预编译 native 库（termux / proot 等）
  assets/                          前端构建产物（不要手改）
  res/                             Android 资源与图标
js/                                前端 ESM 源码（esbuild 打包，无框架）
  core/                            protocol / streaming / browser / dom-text / usage ...
  ui/                              app.html / ocean.css / chat-view / settings-view / studio ...
scripts/                           构建、版本、打包脚本 + runtime/（offline 镜像脚本）
test/                              Node 测试（64 个 *.test.mjs）+ android-runtime（Maven/JUnit）
third_party/                       第三方源码与许可（termux-build / termux-pty / assistant-ui ...）
docs/                              BUILD.md / HISTORY.md / VISUAL-LANGUAGE.md
```

### Android 壳（`app/src/main/java/io/github/deepseekbridge/`）

- **入口与运行时**：`MainActivity`（WebView 宿主）、`StudioApplication`、`StudioRuntime`、`BridgeRuntime`、`BridgeService`、`LoopbackServer`（本地 HTTP 桥）。
- **本机直连工具链**：`HostToolchain` 生成 `host-env/env.sh`，通过 `/system/bin/linker64` 包装 `$PREFIX/bin` 二进制（node/npm/python3/git/curl 等）并注入 `inkvoy_env` / `inkvoy_install_pkg` 等命令。
- **模型网关**：`ProviderGateway`（SSE、120s 超时、重定向、可重试状态码）、`OpenAiAccounts`、`NetworkSettings`、`NetworkErrors`。
- **浏览器与代理**：`ComputerBrowser`（内置浏览器 + 轻量 DevTools 日志捕获）、`BrowserScripts`、`LocalSocksRelay`（本地 HTTP→SOCKS5 中继）。
- **设备能力**：`AppControlService` / `AccessSettings`（无障碍）、`ShizukuBridge` / `ShizukuBridgeProvider` / `moe.shizuku.api.BinderContainer`（Shizuku）。
- **状态与文件**：`EncryptedStateStore`、`LocalState`、`ProjectFiles`、`FileRevisions`、`ChatMedia`、`ToolJournal`、`ManagedTasks`、`ExtensionHub`、`ExtensionImports`。
- **其他**：`RuntimeInstaller` / `RuntimeAssets` / `RuntimeImages`、`NativePty`、`CommandCapture`、`CrashDiagnostics`、`DisplayMode`。

### 前端（`js/`）

- 入口：`js/entry.js` → `engine.bundle.js`；`compute-worker.js` → `compute.worker.js`；`mcp-worker.js` → `mcp.worker.js`。
- 逻辑：`engine.js`、`client.js` / `client-stream.js`、`providers.js`、`anthropic.js`、`responses.js`、`context.js`、`memory.js`、`agent-tools.js`、`workflow.js`、`tasks.js`、`extensions.js`、`hub.js`、`browser-*.js`、`platform.js`。
- UI：`js/ui/app.html`、`ocean.css`（统一海洋主题，构建时与 xterm.css 合并为 `app.css`）、`chat-view.js`、`settings-view.js`、`studio.js`、`file-manager.js`、`questions.js`、`syntax.js`、`icons.js`、`viewport.js`。

### 构建产物（`app/src/main/assets/`）

`engine.bundle.js`、`compute.worker.js`、`mcp.worker.js`、`app.css`、`engine.html`、`browser-observation.js`、`browser-actions.js`、`browser-script.js`、`release-notes.json`、`runtime/manifest.json`。
全部由 `npm run build:assets` 生成，**不要手改**。

## 常用构建命令

前置：Node.js 24（CI 使用 Node 20）+ npm；APK 构建还需 JDK 17（javac/keytool）、Android SDK（build-tools + platforms/android-*）、python3。

```bash
npm ci                         # 安装依赖（esbuild / xterm / ajv / @modelcontextprotocol/client）
npm run build:assets           # 打包前端 → app/src/main/assets/
node scripts/build-assets.mjs --debug   # 调试构建（不压缩 JS/CSS；打包 APK 前需重跑默认构建）
npm test                       # Node 测试（64 个 *.test.mjs）
node scripts/set-version.mjs 1.4.1 71   # 同步 version/versionCode（package.json、AndroidManifest.xml、pom）
node scripts/verify-version-sync.mjs    # 校验 version/versionCode 在 package.json、Manifest、hub.js、release-notes、README、CHANGELOG 中一致
bash scripts/build-apk.sh      # 构建并签名 Lite APK（Linux/macOS/GitHub Actions/带 SDK 的 Android）
```

`build-apk.sh` 产物：`dist/inkvoy-<version>-lite.apk` 与 `dist/inkvoy-latest.apk`；存在 `/storage/emulated/0/Download` 时会自动复制为 `inkvoy-v<version>.apk`。

可选环境变量：`ANDROID_HOME` / `ANDROID_SDK_ROOT`、`BUILD_DIR`、`OUT_DIR`、`KEYSTORE_PATH`、`KEYSTORE_PASS`、`KEY_ALIAS`。

Windows：

```powershell
./scripts/build-apk.ps1 -Flavor lite -Toolchain "$PWD/.build-tools/android/toolchain.json" -SigningDirectory "$env:LOCALAPPDATA/Inkvoy/signing" -BuildDirectory "$PWD/build" -ArtifactDirectory "$PWD/dist"
```

Android 框架回归测试（JDK 17 + Maven 3.9，需要已构建的 offline APK）：

```bash
python3 scripts/provision-android-test.py
mvn -f test/android-runtime/pom.xml -Dstudio.testApk=/abs/path/inkvoy-<version>-offline.apk test
```

GitHub Actions：`.github/workflows/checks.yml`（`npm install` → `verify-version-sync.mjs` → `build:assets` → `test`）与 `build-apk.yml`（`npm install` → `verify-version-sync.mjs` → `npm test` → `bash scripts/build-apk.sh` → 上传 `dist/*.apk` artifact；推送 `v*` tag 时通过 softprops/action-gh-release 自动创建 Release 并上传 `inkvoy-X.Y.Z-lite.apk`、`inkvoy-latest.apk`、`*.sha256`）。

## 注意事项

- **不要提交生成的资产**：`engine.bundle.js`、`app.css`、`*.worker.js`、`engine.html` 等由 `build:assets` 生成，改 `js/` 或 `js/ui/ocean.css` 后重跑；提 PR/发版前用默认（压缩）构建。
- **版本号需同步**：`package.json`（可用 `node scripts/set-version.mjs` 一并更新 `app/src/main/AndroidManifest.xml` 与 `test/android-runtime/pom.xml`），并同步 `js/hub.js`、`app/src/main/assets/release-notes.json`、`CHANGELOG.md`、`README.md`、`README.en.md`；提交前运行 `node scripts/verify-version-sync.mjs` 校验（CI 也会跑）。
- **无 Gradle**：APK 由 `aapt2` → `javac --release 8` → `d8 --min-api 26` → `zip` → `zipalign` → `apksigner` 手工组装；需要 bash（`mapfile`）、python3、JDK 17、Android SDK。缺少 SDK 会直接报错退出。
- **签名**：未提供 `KEYSTORE_PATH/KEYSTORE_PASS` 时脚本会在 `build/signing/inkvoy-debug.jks` 自动生成临时调试签名；设置 `STRICT_SIGNING=1` 会强制要求已存在的 `KEYSTORE_PATH` 与显式 `KEYSTORE_PASS`。正式私钥不公开、不入库，签名不同无法覆盖安装。
- **Lite 与 Offline**：默认 Lite（约 1.1 MB），不含运行时镜像；Offline 需要 `app/src/main/assets/runtime/debian-arm64.tar.gz` 与同目录 `manifest.json` 的尺寸/SHA-256 匹配（大文件不进普通 Git）。
- **Android 13+ SELinux**：`app_data_file` 下的 `.termux/bin` 二进制不能直接 exec，必须经 `/system/bin/linker64` 调用；`host-env/env.sh` 会生成 curl/node/python3 等包装函数。MCP stdio 脚本被 app 拉起时不会继承 shell 函数，需自行 source `env.sh` 或直接调用 `linker64`。
- **测试范围**：Node 测试覆盖核心逻辑与部分 UI（个别 UI 测试依赖 Playwright/Chromium 或 Edge）；`test/android-runtime` 需要真实构建的 offline APK；框架测试不等于真机验收。
- **发布流程**：确认 `verify-version-sync.mjs` 与测试通过后，提交快照并推送 tag `vX.Y.Z`；`build-apk.yml` 会自动构建签名 APK 并创建 GitHub Release（Latest 跟随最新 tag）。需要时再补写 Release 说明。
- **安全**：不要提交 `.github-token`、keystore、签名密码、`.env` 等敏感文件。
