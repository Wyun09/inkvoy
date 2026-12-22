// Static HTML shell template for Settings view.
// Extracted from js/ui/settings-view.js for modular maintainability.

import { svgIcon } from './icons.js';
import { escapeHtml as esc } from './sanitize.js';

export function buildSettingsShellHtml({ presets, builtinSkills, toastStyles, promptPresets, currentAppVersion, envStatusText }) {
  const PRESETS = presets;
  const BUILTIN_SKILLS = builtinSkills;
  const TOAST_STYLES = toastStyles;
  const PROMPT_PRESETS = promptPresets;
  const CURRENT_APP_VERSION = currentAppVersion;
  const subHead = title => `
    <div class="s-sub-head">
      <button type="button" class="s-back-btn" data-sback aria-label="返回设置">
        ${svgIcon('arrowLeft', 'ic sm')}
      </button>
      <div class="s-sub-title">${esc(title)}</div>
    </div>
  `;

  return `
    <div class="s-shell">
      <div class="s-body">
        <!-- LEVEL 1: SETTINGS HOME MENU (Master-Detail, Zero Top Tabs) -->
        <div class="s-view active" data-sview="home">
          <button type="button" class="s-hero-card" data-snav="models">
            <span class="s-menu-ic">${svgIcon('cpu', 'ic')}</span>
            <div class="s-hero-info">
              <div class="s-hero-title">模型与通道</div>
              <div class="s-hero-sub" id="s-home-model-sub">DeepSeek 网页通道</div>
            </div>
            <span class="s-hero-badge" id="s-home-model-badge">网页</span>
          </button>

          <div class="s-menu-group">
            <button type="button" class="s-menu-item" data-snav="models">
              <span class="s-menu-ic">${svgIcon('layers', 'ic')}</span>
              <span class="s-menu-title">模型与接口</span>
              <span class="s-menu-val" id="s-home-providers-val">默认</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="chat">
              <span class="s-menu-ic">${svgIcon('chat', 'ic')}</span>
              <span class="s-menu-title">对话与上下文</span>
              <span class="s-menu-val" id="s-home-chat-val">联网开</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="search">
              <span class="s-menu-ic">${svgIcon('search', 'ic')}</span>
              <span class="s-menu-title">联网搜索 API</span>
              <span class="s-menu-val" id="s-home-search-val">DeepSeek</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="memory">
              <span class="s-menu-ic">${svgIcon('spark', 'ic')}</span>
              <span class="s-menu-title">Agent 与记忆</span>
              <span class="s-menu-val" id="s-home-mem-val">0/100</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="gateway">
              <span class="s-menu-ic">${svgIcon('terminal', 'ic')}</span>
              <span class="s-menu-title">本机 API 网关</span>
              <span class="s-menu-val" id="s-home-gw-val">未启动</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="extensions">
              <span class="s-menu-ic">${svgIcon('puzzle', 'ic')}</span>
              <span class="s-menu-title">扩展与浏览器</span>
              <span class="s-menu-val" id="s-home-ext-val"></span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="workspace">
              <span class="s-menu-ic">${svgIcon('folder', 'ic')}</span>
              <span class="s-menu-title">工作区与运行环境</span>
              <span class="s-menu-val" id="s-home-env-val"></span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>

          <div class="s-menu-group">
            <button type="button" class="s-menu-item" data-snav="display">
              <span class="s-menu-ic">${svgIcon('sun', 'ic')}</span>
              <span class="s-menu-title">外观与显示</span>
              <span class="s-menu-val" id="s-home-theme-val">浅色</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="system">
              <span class="s-menu-ic">${svgIcon('shield', 'ic')}</span>
              <span class="s-menu-title">系统权限与数据</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="proxy">
              <span class="s-menu-ic">${svgIcon('globe', 'ic')}</span>
              <span class="s-menu-title">代理与分流 (S5)</span>
              <span class="s-menu-val" id="s-home-proxy-val">直连</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-menu-item" data-snav="hub">
              <span class="s-menu-ic">${svgIcon('globe', 'ic')}</span>
              <span class="s-menu-title">官网与公告</span>
              <span class="s-menu-val" id="s-home-hub-val">v${CURRENT_APP_VERSION}</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 1 — 模型与接口 -->
        <div class="s-view" data-sview="models">
          ${subHead('模型与接口')}
          <div class="s-sec-title">当前通道</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('globe', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">DeepSeek 网页版</div>
                <div class="s-row-sub" id="s-ds-status">通过内置专用浏览器登录</div>
              </div>
              <div class="s-row-actions">
                <button type="button" class="s-pill" id="s-ds-check">检测</button>
                <button type="button" class="s-pill primary" id="s-ds-login">登录</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('layers', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">使用中的模型</div>
                <div class="s-row-sub" id="s-current-model">DeepSeek 网页通道</div>
              </div>
              <button type="button" class="s-pill" id="s-use-web">切回网页</button>
            </div>
          </div>

          <div class="s-group" id="s-providers-group" style="display:none">
            <div id="s-providers-list"></div>
          </div>

          <div class="s-sec-title">多角色模型路由</div>
          <div class="s-group" id="s-fallback-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('spark', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">快速/压缩模型</div>
                <div class="s-row-sub">上下文压缩、标题摘要与轻量后台任务优先使用</div>
              </div>
              <select id="s-fast-select" class="s-select-compact" aria-label="快速/压缩模型">
                <option value="">跟随当前</option>
              </select>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('eye', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">视觉/控屏模型</div>
                <div class="s-row-sub">Phone-Use 识图与独立视觉子代理 (ui_subagent) 优先使用</div>
              </div>
              <select id="s-vision-select" class="s-select-compact" aria-label="视觉/控屏模型">
                <option value="">跟随当前</option>
              </select>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('shield', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">容灾备用模型</div>
                <div class="s-row-sub">主接口限流 (429) 或超时重试失败后自动切换</div>
              </div>
              <select id="s-fallback-select" class="s-select-compact" aria-label="容灾备用模型">
                <option value="">关闭</option>
              </select>
            </div>
          </div>

          <div class="s-sec-title">添加自定义 API</div>
          <div class="s-group s-form-card">
            <div class="s-presets" id="s-presets">
              ${PRESETS.map((p, i) => `<button type="button" class="s-chip" data-preset="${i}">${esc(p.label)}</button>`).join('')}
            </div>
            <div class="s-field">
              <label for="s-api-name">名称</label>
              <input id="s-api-name" placeholder="例如 DeepSeek API / OpenAI">
            </div>
            <div class="s-field">
              <label for="s-api-endpoint">接口地址</label>
              <input id="s-api-endpoint" placeholder="https://api.deepseek.com/v1">
            </div>
            <div class="s-field">
              <label for="s-api-key">API Key</label>
              <input id="s-api-key" type="password" placeholder="sk-...（支持英文逗号分隔多 Key 轮询与 429 自动冷却）">
            </div>
            <div class="s-field">
              <label for="s-api-model">模型 ID</label>
              <div class="s-inline-input">
                <input id="s-api-model" placeholder="deepseek-chat">
                <button type="button" class="s-pill" id="s-fetch-models">获取模型</button>
              </div>
            </div>
            <div id="s-fetched-models" class="s-model-chips" style="display:none"></div>
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">深度思考与视觉能力</div>
              </div>
              <button type="button" class="micro-switch on" id="s-api-reasoning" role="switch" aria-checked="true"></button>
            </div>
            <div class="s-row s-row-center">
              <button type="button" class="s-pill primary full" id="s-api-save">保存并设为当前模型</button>
            </div>
          </div>

          <div class="s-sec-title">ChatGPT 账号授权</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('user', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">官方网页授权</div>
                <div class="s-row-sub" id="s-acct-count">通过官方网页授权使用</div>
              </div>
              <div class="s-row-actions">
                <button type="button" class="s-pill" id="s-acct-usage">用量</button>
                <button type="button" class="s-pill primary" id="s-acct-login">登录</button>
              </div>
            </div>
            <div id="s-accounts-list"></div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 2 — 对话与上下文 -->
        <div class="s-view" data-sview="chat">
          ${subHead('对话与上下文')}
          <div class="s-sec-title">上下文管理</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" id="s-open-context">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">上下文容量与压缩</div>
                <div class="s-row-sub">Token 占用、自动压缩与无损恢复</div>
              </div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>

          <div class="s-sec-title">默认策略</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('globe', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">联网搜索</div>
                <div class="s-row-sub">新会话默认开启实时联网</div>
              </div>
              <div class="s-seg" id="s-search-policy">
                <button type="button" class="active" data-val="on">开启</button>
                <button type="button" data-val="off">关闭</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('check', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">Agent 协议</div>
                <div class="s-row-sub">工具调用参数校验严格程度</div>
              </div>
              <div class="s-seg" id="s-agent-policy">
                <button type="button" class="active" data-val="strict">严格</button>
                <button type="button" data-val="compat">兼容</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">省流量与省 Token 引擎</div>
                <div class="s-row-sub">截屏自适应压缩、静态画面去重、网页本地提纯</div>
              </div>
              <button type="button" class="micro-switch on" id="s-data-saver-sw" role="switch" aria-checked="true"></button>
            </div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 3 — 本机 API 网关 -->
        <div class="s-view" data-sview="gateway">
          ${subHead('本机 API 网关')}
          <div class="s-sec-title">服务状态</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title" id="s-gw-title">本机接口服务</div>
                <div class="s-row-sub" id="s-gw-sub">免 API Key 直连 · http://127.0.0.1:8787/v1</div>
              </div>
              <button type="button" class="micro-switch" id="s-gw-toggle" role="switch" aria-checked="false"></button>
            </div>
            <div class="s-metrics">
              <div class="s-metric"><span class="s-metric-val" id="s-gw-req">0</span><span class="s-metric-k">累计请求</span></div>
              <div class="s-metric"><span class="s-metric-val" id="s-gw-cont">0</span><span class="s-metric-k">会话续接</span></div>
              <div class="s-metric"><span class="s-metric-val" id="s-gw-ttft">--</span><span class="s-metric-k">平均首字</span></div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('check', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">通道检测</div></div>
              <div class="s-row-actions">
                <button type="button" class="s-pill" id="s-gw-inspect">自检</button>
                <button type="button" class="s-pill primary" id="s-gw-test">自测</button>
              </div>
            </div>
          </div>

          <div class="s-sec-title">外接客户端配置（点击复制）</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" data-copy-field="url">
              <span class="s-row-ic">${svgIcon('link', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">API 地址</div><div class="s-row-sub">http://127.0.0.1:8787/v1（无需密钥）</div></div>
              <span class="s-row-chev">${svgIcon('copy', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-copy-field="model">
              <span class="s-row-ic">${svgIcon('cpu', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">模型名称</div><div class="s-row-sub">deepseek-web</div></div>
              <span class="s-row-chev">${svgIcon('copy', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-copy-field="config">
              <span class="s-row-ic">${svgIcon('fileCode', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">OpenAI 客户端配置</div></div>
              <span class="s-row-chev">${svgIcon('copy', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-copy-field="claude">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">Claude Code 环境变量</div></div>
              <span class="s-row-chev">${svgIcon('copy', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-copy-field="diagnostics">
              <span class="s-row-ic">${svgIcon('alert', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">诊断日志摘要</div></div>
              <span class="s-row-chev">${svgIcon('copy', 'ic sm')}</span>
            </button>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 4 — 扩展与浏览器 -->
        <div class="s-view" data-sview="extensions">
          ${subHead('扩展与浏览器')}
          <div class="s-sec-title">创造模式</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('spark', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">AI 创造模式</div>
                <div class="s-row-sub">开启后 AI 可自行编写并立即启用 MCP 插件与 Skill</div>
              </div>
              <button type="button" class="micro-switch" id="s-creator-sw" role="switch" aria-checked="false"></button>
            </div>
          </div>

          <div class="s-sec-title">内置浏览器与设备操控</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" id="s-open-computer">
              <span class="s-row-ic">${svgIcon('globe', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">电脑模式 / 虚拟浏览器</div><div class="s-row-sub">预览 :5173、运行脚本、AI 操控</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" id="s-open-browser">
              <span class="s-row-ic">${svgIcon('external', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">DeepSeek 专用浏览器</div><div class="s-row-sub">登录或刷新网页会话</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-snav="appcontrol">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">App 操控（无障碍）</div><div class="s-row-sub">选择允许操控的应用并启用会话</div></div>
              <span class="s-menu-val" id="s-ext-ac-val">去配置</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">MCP 工具服务 · <span id="s-mcp-count">0 项</span></span>
            <button type="button" class="s-pill" id="s-mcp-add-toggle">添加 MCP</button>
          </div>
          <div class="s-group s-form-card" id="s-mcp-add-box" hidden>
            <div class="s-field">
              <label for="s-mcp-input">粘贴 MCP 地址、启动命令（npx / node / python3）或 JSON</label>
              <div class="s-inline-input">
                <input id="s-mcp-input" placeholder="https://... 或 npx -y @modelcontextprotocol/...">
                <button type="button" class="s-pill primary" id="s-mcp-add">保存</button>
              </div>
            </div>
          </div>
          <div class="s-group s-ext-cards" id="s-mcp-list"></div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">Skill 技能库 · <span id="s-plugin-count">0 个</span></span>
            <div class="s-row-actions">
              <button type="button" class="s-pill" id="s-skill-reload">手动加载</button>
              <button type="button" class="s-pill" id="s-skill-import-toggle">导入</button>
              <button type="button" class="s-pill primary" id="s-skill-add-toggle">自建</button>
            </div>
          </div>
          <div class="s-group s-form-card" id="s-skill-add-box" hidden>
            <div class="s-field">
              <label for="s-skill-name">新建 Skill（保存后自动启用并主动加载）</label>
              <input id="s-skill-name" placeholder="技能名称，例如：架构重构规范">
              <textarea id="s-skill-body" class="s-textarea" rows="4" placeholder="输入 Markdown 技能指令内容…"></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
                <button type="button" class="s-pill" id="s-skill-cancel">取消</button>
                <button type="button" class="s-pill primary" id="s-skill-save">保存并启用</button>
              </div>
            </div>
          </div>
          <div class="s-group s-form-card" id="s-skill-import-box" hidden>
            <button type="button" class="s-row s-row-tap" id="s-plugin-zip">
              <span class="s-row-ic">${svgIcon('download', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">从本地文件导入 ZIP / SKILL.md</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <div class="s-field">
              <label for="s-plugin-url">从 GitHub 仓库导入</label>
              <div class="s-inline-input">
                <input id="s-plugin-url" placeholder="https://github.com/owner/repo">
                <button type="button" class="s-pill primary" id="s-plugin-url-btn">导入</button>
              </div>
            </div>
          </div>
          <div class="s-group s-ext-cards" id="s-plugin-list"></div>
          <div class="s-group s-form-card">
            <div class="s-field" style="padding-bottom:6px">
              <label>内置精选技能（点击一键安装并启用）</label>
            </div>
            <div class="s-presets" id="s-builtin-skills">
              ${BUILTIN_SKILLS.map(sk => `<button type="button" class="s-chip" data-builtin-skill="${esc(sk.id)}">${esc(sk.label)}</button>`).join('')}
            </div>
          </div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">原生 JS 插件包（V8 零依赖） · <span id="s-jsplug-count">0 个</span></span>
            <div class="s-row-actions">
              <button type="button" class="s-pill" id="s-jsplug-sample">示例</button>
              <button type="button" class="s-pill primary" id="s-jsplug-add-toggle">新建</button>
            </div>
          </div>
          <div class="s-group s-form-card" id="s-jsplug-add-box" hidden>
            <div class="s-field">
              <label for="s-jsplug-name">插件名称（支持导出 tools 与 beforeTool/afterTool 钩子）</label>
              <input id="s-jsplug-name" placeholder="例如：时间戳与文本统计">
              <textarea id="s-jsplug-code" class="s-textarea" rows="6" placeholder="exports.meta = { name: '...' };&#10;exports.tools = [ ... ];"></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
                <button type="button" class="s-pill" id="s-jsplug-cancel">取消</button>
                <button type="button" class="s-pill primary" id="s-jsplug-save">保存并启用</button>
              </div>
            </div>
          </div>
          <div class="s-group s-ext-cards" id="s-jsplug-list"></div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">轻量自动化规则（定时 / 通知触发） · <span id="s-auto-count">0 条</span></span>
            <button type="button" class="s-pill primary" id="s-auto-add-toggle">新建规则</button>
          </div>
          <div class="s-group s-form-card" id="s-auto-add-box" hidden>
            <div class="s-field">
              <label for="s-auto-name">规则名称</label>
              <input id="s-auto-name" placeholder="例如：每小时巡检工作区 / 收到验证码自动整理">
            </div>
            <div class="s-field">
              <label for="s-auto-trigger">触发方式</label>
              <select id="s-auto-trigger" class="s-select-compact" style="width:100%">
                <option value="manual">手动触发</option>
                <option value="interval">定时周期（分钟）</option>
                <option value="notification">系统通知关键字触发</option>
              </select>
            </div>
            <div class="s-field" id="s-auto-interval-row" hidden>
              <label for="s-auto-interval">执行间隔（分钟，1 - 1440）</label>
              <input id="s-auto-interval" type="number" min="1" max="1440" value="60">
            </div>
            <div class="s-field" id="s-auto-notif-row" hidden>
              <label for="s-auto-pkg">监听包名与关键词（留空则匹配全部通知）</label>
              <div class="s-inline-input">
                <input id="s-auto-pkg" placeholder="包名（可选，如 com.tencent.mm）">
                <input id="s-auto-kw" placeholder="关键词（如 告警 / 验证码）">
              </div>
            </div>
            <div class="s-field">
              <label for="s-auto-prompt">触发后发送给 Agent 的指令</label>
              <textarea id="s-auto-prompt" class="s-textarea" rows="3" placeholder="例如：读取最新通知并整理关键信息，必要时执行检查。"></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
                <button type="button" class="s-pill" id="s-auto-cancel">取消</button>
                <button type="button" class="s-pill primary" id="s-auto-save">保存规则</button>
              </div>
            </div>
          </div>
          <div class="s-group s-ext-cards" id="s-auto-list"></div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 4B — App 操控（无障碍） -->
        <div class="s-view" data-sview="appcontrol">
          ${subHead('App 操控（无障碍）')}
          <div class="s-sec-title">服务状态</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title" id="s-ac-conn-title">正在检测无障碍服务…</div>
                <div class="s-row-sub" id="s-ac-notice">需先在系统设置中开启 Inkvoy 无障碍服务，再勾选允许操控的应用</div>
              </div>
              <span class="s-ext-pill" id="s-ac-pill">检测中</span>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-ac-open-sys">打开系统无障碍设置</button>
              <button type="button" class="s-pill" id="s-ac-refresh">重新检测</button>
            </div>
          </div>

          <div class="s-sec-title">系统通知流（验证码自动读取）</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('bell', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title" id="s-nl-conn-title">正在检测通知使用权…</div>
                <div class="s-row-sub" id="s-nl-notice">授权后，Phone-Use 可自动读取短信/应用验证码并监听告警通知</div>
              </div>
              <span class="s-ext-pill muted" id="s-nl-pill">未开启</span>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-nl-open-sys">开启通知使用权</button>
              <button type="button" class="s-pill" id="s-nl-refresh">刷新状态</button>
            </div>
          </div>

          <div class="s-sec-title">本次操控授权</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">确认授权操控已选应用</div>
                <div class="s-row-sub">AI 仅能操作下方勾选的应用，屏幕上始终保留「暂停操控」悬浮按钮</div>
              </div>
              <button type="button" class="micro-switch" id="s-ac-consent" role="switch" aria-checked="false"></button>
            </div>
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">切出时自动小窗（画中画）</div>
                <div class="s-row-sub">离开应用或 AI 操控其他 App 时自动缩小为悬浮小窗</div>
              </div>
              <button type="button" class="micro-switch" id="s-autopip-sw" role="switch" aria-checked="false"></button>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary full" id="s-ac-arm-btn">启用本次操控</button>
              <button type="button" class="s-pill" id="s-enter-pip-now">立即小窗</button>
            </div>
          </div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">允许操控的应用 · <span id="s-ac-count">0 个已选</span></span>
            <button type="button" class="s-pill" id="s-ac-clear">清空</button>
          </div>
          <div class="s-group s-form-card">
            <div class="s-field" style="padding-bottom:8px">
              <input id="s-ac-search" placeholder="搜索已安装应用名称或包名…">
            </div>
            <div id="s-ac-list" class="s-ac-list"></div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 5 — 工作区与运行环境 -->
        <div class="s-view" data-sview="workspace">
          ${subHead('工作区与运行环境')}
          <div class="s-sec-title">本机运行环境</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">运行环境状态</div>
                <div class="s-row-sub" id="s-env-status">${esc(envStatusText)}</div>
              </div>
              <div class="s-row-actions">
                <button type="button" class="s-pill" id="s-env-refresh">刷新</button>
                <button type="button" class="s-pill" id="s-env-test">测试</button>
              </div>
            </div>
          </div>

          <div class="s-sec-title">环境包与离线镜像</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" data-snav="lsp">
              <span class="s-row-ic">${svgIcon('fileCode', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">LSPosed 框架</div><div class="s-row-sub">检测 LSPosed / LSPatch 环境与已安装 Xposed 模块</div></div>
              <span class="s-menu-val" id="s-ws-lsp-val">检测</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" id="s-env-packages">
              <span class="s-row-ic">${svgIcon('layers', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">环境包与工具链</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" id="s-env-import">
              <span class="s-row-ic">${svgIcon('folder', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">导入离线环境包</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" id="s-env-download">
              <span class="s-row-ic">${svgIcon('download', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">在线下载扩展环境</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>

          <div class="s-sec-title">常驻后台进程</div>
          <div class="s-group">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">后台服务</div>
                <div class="s-row-sub" id="s-proc-sub">当前工作区进程</div>
              </div>
              <button type="button" class="s-pill" id="s-proc-refresh">刷新</button>
            </div>
            <div id="s-proc-list"></div>
          </div>

          <div class="s-sec-title">工作区文件变更</div>
          <div class="s-group">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">近期修改记录</div>
                <div class="s-row-sub" id="s-chg-sub">查看或还原近期 AI 修改</div>
              </div>
              <button type="button" class="s-pill" id="s-chg-refresh">刷新</button>
            </div>
            <div id="s-chg-list"></div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 6 — 外观与显示 -->
        <div class="s-view" data-sview="display">
          ${subHead('外观与显示')}
          <div class="s-sec-title">界面风格</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('sun', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">外观模式</div></div>
              <div class="s-seg" id="s-theme-seg">
                <button type="button" data-val="light">浅色</button>
                <button type="button" data-val="dark">深色</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">显示比例</div></div>
              <div class="s-seg" id="s-scale-seg">
                <button type="button" data-val="90">紧凑</button>
                <button type="button" class="active" data-val="100">标准</button>
                <button type="button" data-val="110">舒适</button>
                <button type="button" data-val="120">大号</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('refresh', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">屏幕方向</div></div>
              <div class="s-seg" id="s-orient-seg">
                <button type="button" class="active" data-val="auto">自动</button>
                <button type="button" data-val="portrait">竖屏</button>
                <button type="button" data-val="landscape">横屏</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('maximize', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">沉浸全屏</div></div>
              <button type="button" class="micro-switch" id="s-fullscreen-sw" role="switch" aria-checked="false"></button>
            </div>
          </div>

          <div class="s-sec-title">Toast 提示质感与动效</div>
          <div class="s-group s-form-card">
            <div class="s-toast-grid" id="s-toast-style-grid">
              ${TOAST_STYLES.map((t) => `
                <button type="button" class="s-toast-option" data-toast-style="${t.id}">
                  <span class="s-toast-opt-title">${esc(t.label)}</span>
                  <span class="s-toast-opt-desc">${esc(t.desc)}</span>
                </button>`).join('')}
            </div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 7 — 系统权限与数据 -->
        <div class="s-view" data-sview="system">
          ${subHead('系统权限与数据')}
          <div class="s-sec-title">Android 系统权限</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" data-perm="permission-files">
              <span class="s-row-ic">${svgIcon('folder', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">所有文件访问权限</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-perm="permission-battery">
              <span class="s-row-ic">${svgIcon('shield', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">忽略电池优化</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-perm="permission-notifications">
              <span class="s-row-ic">${svgIcon('alert', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">通知权限</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-snav="appcontrol">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">无障碍服务（应用操控）</div><div class="s-row-sub">开启服务、选择允许应用并启用操控</div></div>
              <span class="s-menu-val" id="s-sys-ac-val">去配置</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-snav="shizuku">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">Shizuku 增强权限</div><div class="s-row-sub">一键申请 Shizuku 原生授权，免 rish 执行系统级命令</div></div>
              <span class="s-menu-val" id="s-sys-shizuku-val">检测</span>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" data-perm="permission-app-settings">
              <span class="s-row-ic">${svgIcon('settings', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">系统应用详情</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>

          <div class="s-sec-title">会话与数据</div>
          <div class="s-group">
            <button type="button" class="s-row s-row-tap" id="s-export-chat">
              <span class="s-row-ic">${svgIcon('download', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">导出当前会话</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap" id="s-import-chat">
              <span class="s-row-ic">${svgIcon('folder', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">导入 / 恢复会话 (JSON)</div><div class="s-row-sub">从导出的 JSON 文件一键恢复到侧边栏</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <button type="button" class="s-row s-row-tap danger" id="s-reset-conv">
              <span class="s-row-ic">${svgIcon('trash', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">重置网页会话关联</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 8 — 联网搜索 API -->
        <div class="s-view" data-sview="search">
          ${subHead('联网搜索')}
          <div class="s-sec-title">搜索提供方（独立于对话模型，切换任何模型均可联网）</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">搜索提供方</div>
                <div class="s-row-sub">提供的工具：联网搜索 · 网页检索</div>
              </div>
              <select id="s-search-provider" class="s-select">
                <option value="deepseek">DeepSeek API</option>
                <option value="tavily">Tavily</option>
                <option value="bocha">博查 Bocha</option>
                <option value="brave">Brave Search</option>
                <option value="serper">Serper (Google)</option>
                <option value="custom">自定义搜索 API</option>
              </select>
            </div>
            <div class="s-field">
              <label for="s-search-key">搜索 API 密钥</label>
              <input id="s-search-key" type="password" placeholder="粘贴 API Key（DeepSeek 可留空以复用模型 Key）">
            </div>
            <div class="s-field" id="s-search-ep-wrap" hidden>
              <label for="s-search-ep">自定义搜索接口地址</label>
              <input id="s-search-ep" placeholder="https://example.com/v1/search">
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill" id="s-search-test">测试搜索</button>
              <button type="button" class="s-pill primary" id="s-search-save">保存配置</button>
            </div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 9 — Agent 与记忆 -->
        <div class="s-view" data-sview="memory">
          ${subHead('Agent 与记忆')}
          <div class="s-sec-title">执行安全与项目上下文</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('shield', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">命令执行审核模式</div>
                <div class="s-row-sub">审核模式将在高危命令或 Shizuku 操作前弹窗确认</div>
              </div>
              <div class="s-seg" id="s-approval-seg">
                <button type="button" data-val="confirm">审核</button>
                <button type="button" data-val="auto">免审</button>
              </div>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('folder', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">自动加载项目 INKVOY.md</div>
                <div class="s-row-sub">对话时自动读取当前会话与根目录 AGENTS.md / INKVOY.md</div>
              </div>
              <button type="button" class="micro-switch on" id="s-guide-sw" role="switch" aria-checked="true"></button>
            </div>
          </div>

          <div class="s-sec-title">AI 角色模式预设</div>
          <div class="s-group s-form-card">
            <div class="s-preset-grid" id="s-preset-grid">
              ${PROMPT_PRESETS.map((pr) => `
                <button type="button" class="s-preset-chip" data-preset="${pr.id}">
                  <strong>${esc(pr.label)}</strong>
                  <span>${esc(pr.desc)}</span>
                </button>`).join('')}
            </div>
          </div>

          <div class="s-sec-title">自定义斜杠快捷指令 (/)</div>
          <div class="s-group s-form-card">
            <div class="s-field">
              <div class="s-inline-input">
                <input id="s-slash-cmd" placeholder="指令名，如 /test" style="max-width:130px">
                <input id="s-slash-label" placeholder="简称，如 跑测试">
              </div>
              <textarea id="s-slash-prompt" class="s-textarea" rows="2" placeholder="触发后填入的完整提示词模板…" style="margin-top:8px"></textarea>
              <div style="display:flex;gap:8px;margin-top:8px">
                <button type="button" class="s-pill primary" id="s-slash-add">添加斜杠指令</button>
              </div>
            </div>
            <div id="s-slash-list" class="s-slash-list"></div>
          </div>

          <div class="s-sec-title">全局附加系统提示词</div>
          <div class="s-group s-form-card">
            <div class="s-field">
              <textarea id="s-custom-sys-prompt" class="s-textarea" rows="3" placeholder="例如：优先用中文简洁回答，所有 Shell 命令输出为单行…"></textarea>
              <div style="display:flex;gap:8px;margin-top:8px">
                <button type="button" class="s-pill primary" id="s-custom-sys-save">保存附加提示词</button>
                <button type="button" class="s-pill" id="s-custom-sys-clear">清空</button>
              </div>
            </div>
          </div>

          <div class="s-sec-title">自定义 Agent 指令</div>
          <div class="s-group s-form-card">
            <div class="s-field">
              <textarea id="s-agent-profile" class="s-textarea" rows="4" placeholder="输入希望 AI 长期遵循的风格、规范或个人偏好…"></textarea>
              <div style="display:flex;gap:8px;margin-top:8px">
                <button type="button" class="s-pill primary" id="s-profile-save">保存</button>
                <button type="button" class="s-pill" id="s-profile-reset">重置为模板</button>
              </div>
            </div>
          </div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">记忆（自动加载到新对话）</span>
            <span class="s-ext-pill muted" id="s-mem-count">0/100</span>
          </div>
          <div class="s-group s-form-card">
            <div class="s-field">
              <div class="s-inline-input">
                <input id="s-mem-input" placeholder="手动添加一条需要 AI 记住的事实…">
                <button type="button" class="s-pill primary" id="s-mem-add">添加</button>
              </div>
            </div>
          </div>
          <div class="s-group s-ext-cards" id="s-mem-list"></div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 10 — LSPosed 框架 -->
        <div class="s-view" data-sview="lsp">
          ${subHead('LSPosed 框架')}
          <div class="s-sec-title">LSPosed / LSPatch 运行环境</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('layers', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title" id="s-lsp-title">正在检测 LSPosed / LSPatch…</div>
                <div class="s-row-sub" id="s-lsp-notice">支持 Root (Zygisk LSPosed) 与免 Root (LSPatch + Shizuku) 环境检测</div>
              </div>
              <span class="s-ext-pill muted" id="s-lsp-pill">检测中</span>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-lsp-open">打开 LSPosed</button>
              <button type="button" class="s-pill" id="s-lsp-patch">打开 LSPatch</button>
              <button type="button" class="s-pill" id="s-lsp-refresh">重新扫描</button>
            </div>
          </div>
          <div class="s-sec-head-row">
            <span class="s-sec-title">已安装 Xposed / LSPosed 模块 · <span id="s-lsp-summary">检测中</span></span>
          </div>
          <div class="s-group s-ext-cards" id="s-lsp-list"></div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 11 — Shizuku 增强权限 -->
        <div class="s-view" data-sview="shizuku">
          ${subHead('Shizuku 增强权限')}
          <div class="s-sec-title">原生授权状态（无需 rish）</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title" id="s-shizuku-title">正在检测 Shizuku…</div>
                <div class="s-row-sub" id="s-shizuku-notice">通过官方 Shizuku Binder 原生授权，一键获得 ADB / Root 级 Shell 能力</div>
              </div>
              <span class="s-ext-pill muted" id="s-shizuku-pill">检测中</span>
            </div>
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">启用 Shizuku Shell 增强</div>
                <div class="s-row-sub">允许 AI 调用 shizuku_shell 执行系统级诊断与命令</div>
              </div>
              <button type="button" class="micro-switch" id="s-shizuku-sw" role="switch" aria-checked="false"></button>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-shizuku-auth">申请 Shizuku 授权</button>
              <button type="button" class="s-pill" id="s-shizuku-open">打开 Shizuku</button>
              <button type="button" class="s-pill" id="s-shizuku-refresh">重新检测</button>
            </div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 11B — 代理与分流 (SOCKS5 / HTTP) -->
        <div class="s-view" data-sview="proxy">
          ${subHead('代理与分流')}
          <div class="s-sec-title">代理协议</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('globe', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">代理模式</div>
                <div class="s-row-sub" id="s-proxy-status-sub">默认直连，支持 SOCKS5 (S5) 与 HTTP 代理</div>
              </div>
              <div class="s-seg" id="s-proxy-mode-seg">
                <button type="button" class="active" data-val="system">直连</button>
                <button type="button" data-val="socks5">S5</button>
                <button type="button" data-val="http_proxy">HTTP</button>
              </div>
            </div>
          </div>

          <div class="s-sec-title">服务器信息</div>
          <div class="s-group s-form-card" id="s-proxy-fields">
            <div class="s-field">
              <label class="s-label" for="s-proxy-host">代理主机（IP 或域名）</label>
              <input id="s-proxy-host" class="s-input" placeholder="例如 127.0.0.1 或局域网代理 IP">
            </div>
            <div class="s-field">
              <label class="s-label" for="s-proxy-port">端口</label>
              <input id="s-proxy-port" class="s-input" type="number" inputmode="numeric" placeholder="例如 1080 / 10808 / 7890">
            </div>
            <div class="s-field" id="s-proxy-auth-wrap">
              <label class="s-label" for="s-proxy-user">用户名 / 密码（可选，无认证留空）</label>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <input id="s-proxy-user" class="s-input" placeholder="用户名（选填）" autocomplete="off">
                <input id="s-proxy-pass" class="s-input" type="password" placeholder="密码（选填）" autocomplete="off">
              </div>
            </div>
          </div>

          <div class="s-sec-title">智能分流规则</div>
          <div class="s-group">
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('spark', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">AI 请求走原生直连</div>
                <div class="s-row-sub">AI 接口与 DeepSeek 网页直连大陆网络，避免请求超时</div>
              </div>
              <button type="button" class="micro-switch on" id="s-proxy-aidirect-sw" role="switch" aria-checked="true"></button>
            </div>
            <div class="s-row">
              <span class="s-row-ic">${svgIcon('terminal', 'ic sm')}</span>
              <div class="s-row-info">
                <div class="s-row-title">内置浏览器与终端走代理</div>
                <div class="s-row-sub">虚拟桌面浏览器及终端 git / npm / curl 走所选代理线路</div>
              </div>
              <button type="button" class="micro-switch on" id="s-proxy-browser-sw" role="switch" aria-checked="true"></button>
            </div>
          </div>

          <div class="s-group s-form-card">
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="s-pill primary" id="s-proxy-save">保存并生效</button>
              <button type="button" class="s-pill" id="s-proxy-test">测试连通性</button>
            </div>
            <div id="s-proxy-diag" class="s-row-sub" style="margin-top:8px;line-height:1.5"></div>
          </div>
        </div>

        <!-- LEVEL 2: SUB-PAGE 12 — 官网与公告 -->
        <div class="s-view" data-sview="hub">
          ${subHead('官网与公告')}
          <div class="s-sec-title">官网联动服务器</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title">官网地址</div>
                <div class="s-row-sub">客户端将自动拉取官网公告与最新版 APK 下载链接</div>
              </div>
              <span class="s-ext-pill muted" id="s-hub-status">待同步</span>
            </div>
            <div class="s-field-row">
              <input type="url" class="s-input" id="s-hub-url" placeholder="http://59.110.5.166">
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-hub-sync">保存并同步</button>
              <button type="button" class="s-pill" id="s-hub-open-site">访问官网</button>
            </div>
          </div>

          <div class="s-sec-title">版本检查与直链下载</div>
          <div class="s-group s-form-card">
            <div class="s-row">
              <div class="s-row-info">
                <div class="s-row-title" id="s-hub-ver-title">当前版本 v${CURRENT_APP_VERSION}</div>
                <div class="s-row-sub" id="s-hub-ver-sub">点击同步检查官网最新 APK 安装包</div>
              </div>
              <span class="s-ext-pill" id="s-hub-ver-pill">v${CURRENT_APP_VERSION}</span>
            </div>
            <div class="s-ac-actions">
              <button type="button" class="s-pill primary" id="s-hub-download-apk">直接下载 APK</button>
              <button type="button" class="s-pill" id="s-hub-restore-ann">恢复已关闭公告</button>
            </div>
          </div>

          <div class="s-sec-head-row">
            <span class="s-sec-title">官网公告列表</span>
          </div>
          <div class="s-group s-ext-cards" id="s-hub-ann-list"></div>
        </div>
      </div>
    </div>
  `;
}
