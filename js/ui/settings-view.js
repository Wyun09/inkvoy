import { svgIcon } from './icons.js';
import { CURRENT_APP_VERSION, CURRENT_VERSION_CODE, getHubUrl, setHubUrl, getCachedHubData, clearDismissedAnnouncements } from '../hub.js';
import { loadPrefs, savePrefs, PROMPT_PRESETS, TOAST_STYLES } from '../preferences.js';
import { parseMcpInput } from '../extension-input.js';

const PRESETS = [
  { label: 'DeepSeek', name: 'DeepSeek API', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat', reasoning: true, vision: false },
  { label: 'OpenAI', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', model: 'gpt-4o', reasoning: true, vision: true },
  { label: 'Anthropic', name: 'Anthropic', endpoint: 'https://api.anthropic.com/v1', model: 'claude-3-7-sonnet-latest', reasoning: true, vision: true },
  { label: 'OpenRouter', name: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-r1', reasoning: true, vision: true },
  { label: 'Ollama', name: 'Ollama', endpoint: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b', reasoning: false, vision: false }
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BUILTIN_SKILLS = [
  { id: 'debug', label: '排错与修复' },
  { id: 'review', label: '代码审查' },
  { id: 'research', label: '网页调研' },
  { id: 'security', label: '安全审计' },
  { id: 'reverse', label: '逆向分析' },
  { id: 'pentest', label: '授权渗透测试' }
];

const VIEW_ALIASES = {
  connect: 'models',
  prefs: 'display'
};

export function createSettingsView(container, {
  providers,
  extensions,
  native,
  uiAction,
  getBridgeState,
  getTheme,
  setTheme,
  openSurface,
  showToast,
  getProject,
  getSessionId,
  openContext,
  getCreatorMode = () => false,
  setCreatorMode = () => {},
  memory = null
}) {
  const toast = (...args) => showToast?.(...args);
  let activeView = 'home';
  let accounts = [];
  let processes = [];
  let fileChanges = [];
  let fetchedModels = [];
  let envStatusText = '本机直连模式可用';
  let fullscreenOn = false;
  let searchPolicy = 'on';
  let agentPolicy = 'strict';
  let uiScale = '100';
  let orientation = 'auto';
  let appControlStatus = { connected: false, armed: false, notice: '', allowedPackages: [] };
  let appControlApps = [];
  let appControlQuery = '';
  let appControlConsent = false;
  let appControlLoaded = false;
  let previewOpenKey = '';
  let autoPipOn = (() => { try { return localStorage.getItem('inkvoy-auto-pip') === '1'; } catch { return false; } })();
  let shizukuEnabled = (() => { try { return localStorage.getItem('inkvoy-shizuku-enabled') === '1'; } catch { return false; } })();

  const subHead = title => `
    <div class="s-sub-head">
      <button type="button" class="s-back-btn" data-sback aria-label="返回设置">
        ${svgIcon('arrowLeft', 'ic sm')}
      </button>
      <div class="s-sub-title">${esc(title)}</div>
    </div>
  `;

  container.innerHTML = `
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
              <input id="s-api-key" type="password" placeholder="sk-...（仅加密保存在本机）">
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

  const q = sel => container.querySelector(sel);
  const qa = sel => container.querySelectorAll(sel);

  function openView(viewId) {
    const target = VIEW_ALIASES[viewId] || viewId || 'home';
    const isPop = target === 'home' && activeView && activeView !== 'home';
    activeView = target;
    qa('.s-view').forEach(v => {
      const isActive = v.dataset.sview === target;
      v.classList.remove('is-push-in', 'is-pop-in');
      v.classList.toggle('active', isActive);
      if (isActive) {
        void v.offsetWidth;
        v.classList.add(isPop ? 'is-pop-in' : 'is-push-in');
      }
    });
    const body = q('.s-body');
    if (body) body.scrollTop = 0;
    if (target === 'models') void refreshAccounts();
    if (target === 'extensions') { syncCreatorMode(); void refreshExtensions(); void refreshAppControlStatusOnly(); }
    if (target === 'system') void refreshAppControlStatusOnly();
    if (target === 'appcontrol') { syncAutoPip(); void refreshAppControl(); }
    if (target === 'search') renderSearchConfig();
    if (target === 'memory') renderMemory();
    if (target === 'lsp') void refreshLsp();
    if (target === 'shizuku') void refreshShizuku();
    if (target === 'workspace') {
      void refreshEnv();
      void refreshProcesses();
      void refreshChanges();
    }
    if (target === 'display') syncThemeSeg();
    if (target === 'hub') renderHubView(getCachedHubData());
    if (target === 'proxy') void refreshProxyConfig();
  }

  qa('[data-snav]').forEach(btn => btn.addEventListener('click', () => openView(btn.dataset.snav)));
  qa('[data-sback]').forEach(btn => btn.addEventListener('click', () => openView('home')));

  function syncThemeSeg() {
    const t = getTheme();
    qa('#s-theme-seg button').forEach(b => b.classList.toggle('active', b.dataset.val === t));
    const tv = q('#s-home-theme-val');
    if (tv) tv.textContent = t === 'dark' ? '深色' : '浅色';
  }

  function renderBridge() {
    const b = getBridgeState() || {};
    const running = !!(b.running || b.status === 'running' || b.serverRunning);
    const loggedIn = b.loggedIn === true || b.webLoggedIn === true;
    const dsEl = q('#s-ds-status');
    if (dsEl) {
      if (b.inspecting) dsEl.textContent = '正在检测 DeepSeek 网页状态…';
      else if (b.needsVerification) dsEl.textContent = '需要完成人机验证，请点击登录';
      else if (loggedIn) dsEl.textContent = `已登录就绪${b.reasoningMode ? ' · 支持深度思考' : ''}`;
      else if (b.hasInspection) dsEl.textContent = b.lastError || '未登录，请点击登录';
      else dsEl.textContent = '点击检测确认登录状态';
    }
    const gwTitle = q('#s-gw-title');
    const gwSub = q('#s-gw-sub');
    const gwSw = q('#s-gw-toggle');
    if (gwTitle) gwTitle.textContent = running ? '本机接口运行中' : '本机接口已停止';
    if (gwSub) {
      if (b.probeRunning) gwSub.textContent = '正在执行接口自测…';
      else if (b.testStatus) gwSub.textContent = b.testStatus;
      else gwSub.textContent = `免 API Key 直连 · ${b.url || b.endpoint || 'http://127.0.0.1:8787/v1'}`;
    }
    if (gwSw) {
      gwSw.classList.toggle('on', running);
      gwSw.setAttribute('aria-checked', String(running));
    }
    const gwHomeVal = q('#s-home-gw-val');
    if (gwHomeVal) gwHomeVal.textContent = running ? '运行中' : '未启动';

    const reqEl = q('#s-gw-req');
    const contEl = q('#s-gw-cont');
    const ttftEl = q('#s-gw-ttft');
    const totalReq = b.taskboard?.totalRequests ?? b.requestCount ?? b.requests ?? 0;
    const reused = b.conversations?.reused ?? b.continuationCount ?? b.continuations ?? 0;
    const avgMs = b.taskboard?.avgFirstTokenMs ?? b.avgFirstTokenMs ?? 0;
    if (reqEl) reqEl.textContent = String(totalReq);
    if (contEl) contEl.textContent = String(reused);
    if (ttftEl) ttftEl.textContent = avgMs > 0 ? `${Math.round(avgMs)}ms` : '--';

    if (b.orientation && ['auto', 'portrait', 'landscape'].includes(b.orientation)) {
      orientation = b.orientation;
      qa('#s-orient-seg button').forEach(x => x.classList.toggle('active', x.dataset.val === orientation));
    }
    if (typeof b.webSearchDefault === 'boolean') {
      searchPolicy = b.webSearchDefault ? 'on' : 'off';
      qa('#s-search-policy button').forEach(x => x.classList.toggle('active', x.dataset.val === searchPolicy));
      const cv = q('#s-home-chat-val');
      if (cv) cv.textContent = b.webSearchDefault ? '联网开' : '联网关';
    }
    if (typeof b.agentStrict === 'boolean') {
      agentPolicy = b.agentStrict ? 'strict' : 'compat';
      qa('#s-agent-policy button').forEach(x => x.classList.toggle('active', x.dataset.val === agentPolicy));
    }
    if (typeof b.fullscreen === 'boolean') {
      fullscreenOn = b.fullscreen;
      const fsw = q('#s-fullscreen-sw');
      if (fsw) { fsw.classList.toggle('on', fullscreenOn); fsw.setAttribute('aria-checked', String(fullscreenOn)); }
    }
  }

  function renderProviders() {
    const snap = providers.snapshot();
    const cur = providers.current();
    const curEl = q('#s-current-model');
    const label = cur ? `${cur.name} · ${cur.model}` : 'DeepSeek 网页通道（默认）';
    if (curEl) curEl.textContent = label;

    const homeSub = q('#s-home-model-sub');
    const homeBadge = q('#s-home-model-badge');
    const homeProvVal = q('#s-home-providers-val');
    if (homeSub) homeSub.textContent = cur ? `${cur.name} · ${cur.model}` : 'DeepSeek 网页通道';
    if (homeBadge) homeBadge.textContent = cur ? 'API' : '网页';
    if (homeProvVal) homeProvVal.textContent = snap.profiles?.length ? `${snap.profiles.length} 个接口` : '默认';

    const group = q('#s-providers-group');
    const list = q('#s-providers-list');
    if (!group || !list) return;
    if (!snap.profiles?.length) {
      group.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    group.style.display = '';
    list.innerHTML = snap.profiles.map(p => {
      const isCur = snap.activeId === p.id;
      return `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(p.name)} ${isCur ? '<span class="s-badge">当前</span>' : ''}</div>
            <div class="s-row-sub">${esc(p.model)}</div>
          </div>
          <div class="s-row-actions">
            ${isCur ? '' : `<button type="button" class="s-pill" data-p-use="${esc(p.id)}">使用</button>`}
            <button type="button" class="s-pill danger" data-p-del="${esc(p.id)}">删除</button>
          </div>
        </div>
      `;
    }).join('');
    list.querySelectorAll('[data-p-use]').forEach(btn => btn.addEventListener('click', () => {
      providers.select(btn.dataset.pUse);
      renderProviders();
      showToast('已切换模型通道');
    }));
    list.querySelectorAll('[data-p-del]').forEach(btn => btn.addEventListener('click', () => {
      providers.remove(btn.dataset.pDel);
      renderProviders();
      showToast('已删除服务商');
    }));
  }

  async function refreshAccounts() {
    const box = q('#s-accounts-list');
    const cnt = q('#s-acct-count');
    if (!box) return;
    try {
      const res = await native('account.list');
      accounts = Array.isArray(res?.accounts) ? res.accounts : (Array.isArray(res) ? res : []);
      if (cnt) cnt.textContent = accounts.length ? `已授权 ${accounts.length} 个账号` : '通过官方网页授权使用';
      if (!accounts.length) { box.innerHTML = ''; return; }
      box.innerHTML = accounts.map(a => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(a.email || a.name || 'ChatGPT 账号')}</div>
            <div class="s-row-sub">${esc(a.plan || a.status || '已授权')}</div>
          </div>
          <div class="s-row-actions">
            <button type="button" class="s-pill" data-acct-use="${esc(a.id)}">使用</button>
            <button type="button" class="s-pill danger" data-acct-out="${esc(a.id)}">退出</button>
          </div>
        </div>
      `).join('');
      box.querySelectorAll('[data-acct-use]').forEach(b => b.addEventListener('click', () => {
        try {
          const p = providers.upsert({ kind: 'openai-account', accountId: b.dataset.acctUse, name: 'ChatGPT', model: 'gpt-5' });
          providers.select(p.id);
          renderProviders();
          showToast('已切换到 ChatGPT 账号');
        } catch (err) { showToast(err.message); }
      }));
      box.querySelectorAll('[data-acct-out]').forEach(b => b.addEventListener('click', async () => {
        try {
          await native('account.logout', { id: b.dataset.acctOut });
          showToast('已退出账号');
          await refreshAccounts();
        } catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  function syncCreatorMode() {
    const on = !!getCreatorMode();
    const sw = q('#s-creator-sw');
    if (sw) {
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', String(on));
    }
  }

  function updateAppControlBadges() {
    const st = appControlStatus || {};
    const count = Array.isArray(st.allowedPackages) ? st.allowedPackages.length : 0;
    const shortText = st.armed ? `操控中 (${count})` : st.connected ? (count ? `已连接 · ${count} 应用` : '已连接') : '未开启';
    const sysVal = q('#s-sys-ac-val');
    const extVal = q('#s-ext-ac-val');
    if (sysVal) sysVal.textContent = shortText;
    if (extVal) extVal.textContent = shortText;
  }

  function renderAppControl() {
    const st = appControlStatus || {};
    const allowed = new Set(Array.isArray(st.allowedPackages) ? st.allowedPackages : []);
    const titleEl = q('#s-ac-conn-title');
    const noticeEl = q('#s-ac-notice');
    const pillEl = q('#s-ac-pill');
    const consentSw = q('#s-ac-consent');
    const armBtn = q('#s-ac-arm-btn');
    const cntEl = q('#s-ac-count');
    const listEl = q('#s-ac-list');

    updateAppControlBadges();
    if (titleEl) titleEl.textContent = st.connected ? '无障碍服务已连接' : '无障碍服务未开启';
    if (noticeEl) noticeEl.textContent = st.notice || (st.connected ? '请选择允许操控的应用，确认授权后点击启用本次操控。' : '请先点击下方按钮前往系统无障碍设置开启 Inkvoy 服务。');
    if (pillEl) {
      pillEl.textContent = st.armed ? '操控已启用' : (st.connected ? '已连接' : '未开启');
      pillEl.className = 's-ext-pill ' + (st.armed ? 'ok' : (st.connected ? 'info' : 'muted'));
    }
    if (consentSw) {
      const checked = st.armed || appControlConsent;
      consentSw.classList.toggle('on', checked);
      consentSw.setAttribute('aria-checked', String(checked));
    }
    if (armBtn) {
      if (st.armed) {
        armBtn.textContent = '暂停操控';
        armBtn.className = 's-pill danger full';
        armBtn.disabled = false;
      } else {
        armBtn.textContent = '启用本次操控';
        armBtn.className = 's-pill primary full';
        armBtn.disabled = !st.connected || allowed.size === 0 || !appControlConsent;
      }
    }
    if (cntEl) cntEl.textContent = `${allowed.size} 个已选`;
    if (!listEl) return;

    if (!appControlLoaded) {
      listEl.innerHTML = `<div class="s-empty">正在读取本机应用列表…</div>`;
      return;
    }
    if (!appControlApps.length) {
      listEl.innerHTML = `<div class="s-empty">未读取到可操控应用，请点击上方「重新检测」</div>`;
      return;
    }
    const query = appControlQuery.trim().toLowerCase();
    const filtered = appControlApps
      .filter(a => !query || String(a.label || '').toLowerCase().includes(query) || String(a.package || '').toLowerCase().includes(query))
      .sort((a, b) => {
        const as = allowed.has(a.package) ? 0 : 1;
        const bs = allowed.has(b.package) ? 0 : 1;
        if (as !== bs) return as - bs;
        return String(a.label || a.package).localeCompare(String(b.label || b.package), 'zh-Hans');
      });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="s-empty">没有匹配「${esc(appControlQuery)}」的应用</div>`;
      return;
    }
    listEl.innerHTML = filtered.slice(0, 120).map(a => {
      const on = allowed.has(a.package);
      return `
        <div class="s-row s-ac-app-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(a.label || a.package)}</div>
            <div class="s-row-sub">${esc(a.package)}</div>
          </div>
          <button type="button" class="micro-switch ${on ? 'on' : ''}" data-ac-pkg="${esc(a.package)}" role="switch" aria-checked="${on}"></button>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-ac-pkg]').forEach(btn => btn.addEventListener('click', async () => {
      const pkg = btn.dataset.acPkg;
      const next = new Set(Array.isArray(appControlStatus?.allowedPackages) ? appControlStatus.allowedPackages : []);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      try {
        const res = await native('device.configure', { packages: [...next] });
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, allowedPackages: [...next], armed: false };
        renderAppControl();
      } catch (err) {
        showToast(err?.message || '更新允许应用失败');
      }
    }));
  }

  async function refreshAppControlStatusOnly() {
    try {
      const st = await native('device.status');
      if (st && typeof st === 'object') {
        appControlStatus = st;
        updateAppControlBadges();
      }
    } catch {}
  }

  async function refreshAppControl() {
    renderAppControl();
    try {
      const res = await native('device.apps');
      appControlLoaded = true;
      if (res?.status) appControlStatus = res.status;
      appControlApps = Array.isArray(res?.apps) ? res.apps : [];
      if (appControlStatus?.armed) appControlConsent = true;
      renderAppControl();
    } catch (err) {
      appControlLoaded = true;
      appControlStatus = { ...appControlStatus, notice: err?.message || '仅在 Android 真机上可用' };
      renderAppControl();
    }
  }

  async function refreshExtensions() {
    const mcpBox = q('#s-mcp-list');
    const plugBox = q('#s-plugin-list');
    const mcpCnt = q('#s-mcp-count');
    const plgCnt = q('#s-plugin-count');
    const homeExtVal = q('#s-home-ext-val');
    syncCreatorMode();
    try {
      const snap = await extensions.load();
      const servers = snap.servers || [];
      const plugins = snap.plugins || [];
      const statusMap = new Map((snap.status || []).map(st => [st.id, st]));
      const mcpEnabled = servers.filter(s => s.enabled).length;
      const plgEnabled = plugins.filter(p => p.enabled).length;
      const totalExt = servers.length + plugins.length;
      if (homeExtVal) homeExtVal.textContent = totalExt > 0 ? `${mcpEnabled + plgEnabled}/${totalExt} 启用` : '';
      if (mcpCnt) mcpCnt.textContent = servers.length ? `${mcpEnabled}/${servers.length} 已启用` : '暂无';
      if (plgCnt) plgCnt.textContent = plugins.length ? `${plgEnabled}/${plugins.length} 已主动加载` : '暂无';

      if (mcpBox) {
        mcpBox.innerHTML = servers.length ? servers.map(s => {
          const st = statusMap.get(s.id);
          const isStdio = s.type === 'stdio' || (!s.url && !!s.command);
          const transportLabel = isStdio ? 'STDIO' : 'HTTP';
          const statusLabel = !s.enabled ? '已停用' : st?.error ? '连接异常' : st ? `已连接${st.tools ? ' · ' + st.tools + ' 工具' : ''}` : '已启用';
          const statusCls = !s.enabled ? 'muted' : st?.error ? 'err' : 'ok';
          const detail = s.url || [s.command, ...(s.args || [])].filter(Boolean).join(' ') || 'MCP 服务';
          return `
            <div class="s-ext-card">
              <div class="s-ext-top">
                <div class="s-row-info">
                  <div class="s-ext-title-line">
                    <span class="s-row-title">${esc(s.name || s.id)}</span>
                    <span class="s-ext-tag">${transportLabel}</span>
                    <span class="s-ext-pill ${statusCls}">${esc(statusLabel)}</span>
                  </div>
                  <div class="s-row-sub s-ext-mono">${esc(detail)}</div>
                </div>
                <div class="s-row-actions">
                  <button type="button" class="micro-switch ${s.enabled ? 'on' : ''}" data-mcp-tog="${esc(s.id)}" data-enabled="${s.enabled ? '1' : '0'}" role="switch" aria-checked="${!!s.enabled}"></button>
                  <button type="button" class="s-pill danger" data-mcp-del="${esc(s.id)}">删</button>
                </div>
              </div>
              ${st?.error ? `<div class="s-ext-err">${esc(st.error)}</div>` : ''}
            </div>
          `;
        }).join('') : `<div class="s-empty">暂未添加 MCP 服务，可点击右上角「添加 MCP」或开启创造模式让 AI 编写</div>`;
        mcpBox.querySelectorAll('[data-mcp-tog]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.toggle(b.dataset.mcpTog, b.dataset.enabled !== '1'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
        mcpBox.querySelectorAll('[data-mcp-del]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.remove(b.dataset.mcpDel); showToast('已移除 MCP 服务'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
      }

      if (plugBox) {
        plugBox.innerHTML = plugins.length ? plugins.map(p => {
          const skills = p.skills || [];
          const firstSkill = skills[0];
          const pKey = `${p.id}::${firstSkill?.path || ''}`;
          const isPreview = previewOpenKey === pKey && !!firstSkill;
          const desc = p.description || firstSkill?.description || `${skills.length} 个技能`;
          return `
            <div class="s-ext-card">
              <div class="s-ext-top">
                <div class="s-row-info">
                  <div class="s-ext-title-line">
                    <span class="s-row-title">${esc(p.name || p.id)}</span>
                    <span class="s-ext-pill ${p.enabled ? 'ok' : 'muted'}">${p.enabled ? '已主动加载' : '已停用'}</span>
                  </div>
                  <div class="s-row-sub">${esc(desc)}</div>
                </div>
                <div class="s-row-actions">
                  ${firstSkill && p.enabled ? `<button type="button" class="s-pill" data-plg-preview="${esc(p.id)}" data-skill-path="${esc(firstSkill.path)}">${isPreview ? '收起' : '查看'}</button>` : ''}
                  <button type="button" class="micro-switch ${p.enabled ? 'on' : ''}" data-plg-tog="${esc(p.id)}" data-enabled="${p.enabled ? '1' : '0'}" role="switch" aria-checked="${!!p.enabled}"></button>
                  <button type="button" class="s-pill danger" data-plg-del="${esc(p.id)}">删</button>
                </div>
              </div>
              <pre class="s-skill-preview" data-preview-box="${esc(pKey)}" ${isPreview ? '' : 'hidden'}></pre>
            </div>
          `;
        }).join('') : `<div class="s-empty">暂未安装 Skill，可点击下方内置精选技能一键启用，或开启创造模式让 AI 生成</div>`;

        plugBox.querySelectorAll('[data-plg-preview]').forEach(b => b.addEventListener('click', async () => {
          const pid = b.dataset.plgPreview;
          const spath = b.dataset.skillPath;
          const key = `${pid}::${spath}`;
          if (previewOpenKey === key) {
            previewOpenKey = '';
            await refreshExtensions();
            return;
          }
          previewOpenKey = key;
          await refreshExtensions();
          const pre = plugBox.querySelector(`[data-preview-box="${CSS.escape(key)}"]`);
          if (pre) {
            pre.textContent = '加载中…';
            try {
              const text = await extensions.readSkill(pid, spath);
              pre.textContent = text || '（空技能内容）';
            } catch (err) {
              pre.textContent = '读取失败：' + (err?.message || '');
            }
          }
        }));
        if (previewOpenKey) {
          const [pid, spath] = previewOpenKey.split('::');
          const pre = plugBox.querySelector(`[data-preview-box="${CSS.escape(previewOpenKey)}"]`);
          if (pre && !pre.textContent) {
            void extensions.readSkill(pid, spath).then(t => { pre.textContent = t || '（空技能内容）'; }).catch(e => { pre.textContent = '读取失败：' + (e?.message || ''); });
          }
        }
        plugBox.querySelectorAll('[data-plg-tog]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginToggle(b.dataset.plgTog, b.dataset.enabled !== '1'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
        plugBox.querySelectorAll('[data-plg-del]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginRemove(b.dataset.plgDel); showToast('已删除技能'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
      }

      // Highlight already-installed builtin skills
      const installedBuiltins = new Set(plugins.map(p => p.builtin).filter(Boolean));
      qa('#s-builtin-skills [data-builtin-skill]').forEach(chip => {
        chip.classList.toggle('is-installed', installedBuiltins.has(chip.dataset.builtinSkill));
      });
    } catch {
      if (mcpBox) mcpBox.innerHTML = `<div class="s-empty">扩展服务将在真机连接后加载</div>`;
      if (plugBox) plugBox.innerHTML = `<div class="s-empty">技能库将在真机连接后加载</div>`;
    }
  }

  function syncAutoPip() {
    const sw = q('#s-autopip-sw');
    if (sw) {
      sw.classList.toggle('on', autoPipOn);
      sw.setAttribute('aria-checked', String(autoPipOn));
    }
  }

  function renderSearchConfig() {
    const cfg = providers.getSearchConfig?.() || { provider: 'deepseek', apiKey: '', endpoint: '' };
    const sel = q('#s-search-provider');
    const keyEl = q('#s-search-key');
    const epWrap = q('#s-search-ep-wrap');
    const epEl = q('#s-search-ep');
    if (sel) sel.value = cfg.provider || 'deepseek';
    if (keyEl) keyEl.value = cfg.apiKey || '';
    if (epEl) epEl.value = cfg.endpoint || '';
    if (epWrap) epWrap.hidden = (cfg.provider !== 'custom' && cfg.provider !== 'deepseek');
    const hv = q('#s-home-search-val');
    if (hv) hv.textContent = providers.searchProviderLabel?.() || 'DeepSeek';
  }

  function renderMemory() {
    const snap = memory?.snapshot?.() || { agentProfile: '', memories: [], max: 100 };
    const profEl = q('#s-agent-profile');
    if (profEl && document.activeElement !== profEl) profEl.value = snap.agentProfile || '';
    const cntEl = q('#s-mem-count');
    if (cntEl) cntEl.textContent = `${snap.memories.length}/${snap.max || 100}`;
    const hv = q('#s-home-mem-val');
    if (hv) hv.textContent = `${snap.memories.length}/${snap.max || 100}`;
    const listEl = q('#s-mem-list');
    if (!listEl) return;
    listEl.innerHTML = snap.memories.length ? snap.memories.map(m => {
      const d = new Date(m.createdAt || Date.now());
      const ds = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
      return `
        <div class="s-ext-card s-mem-card">
          <div class="s-mem-body">
            <div class="s-mem-text">${esc(m.text)}</div>
            <button type="button" class="s-mem-del" data-mem-del="${esc(m.id)}" aria-label="删除记忆">${svgIcon('trash', 'ic sm')}</button>
          </div>
          <div class="s-mem-date">${esc(ds)}</div>
        </div>
      `;
    }).join('') : `<div class="s-empty">暂无保存的记忆，对话中 AI 会自动沉淀或由你手动添加</div>`;
    listEl.querySelectorAll('[data-mem-del]').forEach(btn => btn.addEventListener('click', () => {
      memory?.remove?.(btn.dataset.memDel);
      renderMemory();
      showToast('已删除记忆');
    }));
  }

  async function refreshLsp() {
    const listEl = q('#s-lsp-list');
    const sumEl = q('#s-lsp-summary');
    const wsVal = q('#s-ws-lsp-val');
    const titleEl = q('#s-lsp-title');
    const noticeEl = q('#s-lsp-notice');
    const pillEl = q('#s-lsp-pill');
    if (!listEl) return;
    try {
      const res = await native('lsposed.status');
      const modules = Array.isArray(res?.modules) ? res.modules : [];
      const count = Number(res?.moduleCount ?? modules.length) || 0;
      const modeLabel = res.lsposedInstalled
        ? `LSPosed ${res.lsposedVersion || ''}`.trim()
        : res.lspatchInstalled
        ? `LSPatch ${res.lspatchVersion || ''}`.trim()
        : res.daemonHint
        ? 'LSPosed 运行中'
        : '未检测到框架';
      if (titleEl) titleEl.textContent = modeLabel;
      if (noticeEl) noticeEl.textContent = res.notice || '';
      if (pillEl) {
        pillEl.textContent = res.lsposedInstalled ? 'LSPosed' : (res.lspatchInstalled ? 'LSPatch' : (res.daemonHint ? '已激活' : '未安装'));
        pillEl.className = 's-ext-pill ' + (res.ready ? 'ok' : 'muted');
      }
      if (sumEl) sumEl.textContent = `${count} 个模块`;
      if (wsVal) wsVal.textContent = res.ready ? `${count} 模块` : '未安装';
      if (!modules.length) {
        listEl.innerHTML = `<div class="s-empty">未扫描到已安装的 Xposed / LSPosed 模块</div>`;
      } else {
        listEl.innerHTML = modules.map(m => `
          <div class="s-ext-card">
            <div class="s-ext-top">
              <div class="s-row-info">
                <div class="s-ext-title-line">
                  <span class="s-row-title">${esc(m.name)}</span>
                  <span class="s-ext-pill ok">${esc(m.version || '模块')}</span>
                </div>
                <div class="s-row-sub s-ext-mono">${esc(m.packageName)}${m.minVersion ? ` · API ${esc(m.minVersion)}+` : ''}</div>
                ${m.description ? `<div class="s-row-sub">${esc(m.description)}</div>` : ''}
              </div>
            </div>
          </div>
        `).join('');
      }
    } catch {
      if (titleEl) titleEl.textContent = '仅在 Android 真机可用';
      listEl.innerHTML = `<div class="s-empty">LSPosed / LSPatch 与模块列表将在真机环境中自动扫描</div>`;
    }
  }

  async function refreshShizuku() {
    const tEl = q('#s-shizuku-title');
    const nEl = q('#s-shizuku-notice');
    const pEl = q('#s-shizuku-pill');
    const authBtn = q('#s-shizuku-auth');
    const sw = q('#s-shizuku-sw');
    const sysVal = q('#s-sys-shizuku-val');
    if (sw) { sw.classList.toggle('on', shizukuEnabled); sw.setAttribute('aria-checked', String(shizukuEnabled)); }
    try {
      const st = await native('shizuku.status');
      const titleText = st.granted
        ? `Shizuku 已授权${st.uidLabel ? ' · ' + st.uidLabel : ''}`
        : st.binderAlive
        ? 'Shizuku 服务已连接（待授权）'
        : st.ready
        ? 'Shizuku 备用 rish 已就绪'
        : st.installed
        ? '已安装 Shizuku（未连接服务）'
        : '未检测到 Shizuku';
      const pillText = st.granted ? '原生授权' : (st.binderAlive ? '待授权' : (st.ready ? 'rish 就绪' : (st.installed ? '未连接' : '未安装')));
      if (tEl) tEl.textContent = titleText;
      if (nEl) nEl.textContent = st.notice || '';
      if (pEl) {
        pEl.textContent = pillText;
        pEl.className = 's-ext-pill ' + (st.granted || st.ready ? 'ok' : (st.binderAlive ? 'info' : 'muted'));
      }
      if (authBtn) {
        authBtn.textContent = st.granted ? '已获 Shizuku 授权' : '申请 Shizuku 授权';
      }
      if (sysVal) sysVal.textContent = pillText;
    } catch {
      if (tEl) tEl.textContent = '仅在 Android 真机可用';
    }
  }

  async function refreshEnv() {
    const el = q('#s-env-status');
    const hv = q('#s-home-env-val');
    try {
      const st = await native('runtime.status');
      envStatusText = st.detail || (st.installed ? '本机直连环境已就绪' : '本机直连模式可用');
      if (el) el.textContent = envStatusText;
      if (hv) hv.textContent = st.installed ? '已就绪' : '';
    } catch {
      if (el) el.textContent = '本机直连模式可用';
    }
  }

  async function refreshProcesses() {
    const box = q('#s-proc-list');
    const sub = q('#s-proc-sub');
    if (!box) return;
    try {
      const res = await native('process.list', { project: getProject() });
      processes = Array.isArray(res?.processes) ? res.processes : (Array.isArray(res) ? res : []);
      if (sub) sub.textContent = processes.length ? `${processes.length} 个后台常驻进程` : '无运行中的后台进程';
      box.innerHTML = processes.length ? processes.map(p => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(p.name || p.command || p.id)}</div>
            <div class="s-row-sub">${esc(p.status || 'running')}</div>
          </div>
          <button type="button" class="s-pill danger" data-proc-stop="${esc(p.id)}">停止</button>
        </div>
      `).join('') : `<div class="s-empty">暂无后台进程</div>`;
      box.querySelectorAll('[data-proc-stop]').forEach(b => b.addEventListener('click', async () => {
        try { await native('process.stop', { id: b.dataset.procStop, project: getProject() }); showToast('已停止进程'); await refreshProcesses(); }
        catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  async function refreshChanges() {
    const box = q('#s-chg-list');
    const sub = q('#s-chg-sub');
    if (!box) return;
    try {
      const res = await native('file.change', { project: getProject() });
      fileChanges = Array.isArray(res?.changes) ? res.changes : (Array.isArray(res) ? res : []);
      if (sub) sub.textContent = fileChanges.length ? `${fileChanges.length} 项文件变更` : '暂无文件修改记录';
      box.innerHTML = fileChanges.length ? fileChanges.slice(0, 20).map(c => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(c.path || c.file || '未命名文件')}</div>
            <div class="s-row-sub">${esc(c.kind || c.action || '已修改')}</div>
          </div>
          ${c.id ? `<button type="button" class="s-pill" data-chg-rev="${esc(c.id)}">还原</button>` : ''}
        </div>
      `).join('') : `<div class="s-empty">暂无修改记录</div>`;
      box.querySelectorAll('[data-chg-rev]').forEach(b => b.addEventListener('click', async () => {
        try { await native('file.revert', { id: b.dataset.chgRev, project: getProject() }); showToast('已还原文件'); await refreshChanges(); }
        catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  // Event bindings
  q('#s-ds-login').addEventListener('click', () => openSurface('browser'));
  q('#s-ds-check').addEventListener('click', () => { uiAction('inspect'); showToast('正在检测 DeepSeek 登录状态…'); });
  q('#s-use-web').addEventListener('click', () => { providers.select(''); renderProviders(); showToast('已切回 DeepSeek 网页通道'); });
  q('#s-acct-login').addEventListener('click', async () => {
    try {
      const res = await native('account.begin');
      if (res?.url) uiAction('account-auth', { url: res.url });
      else uiAction('account-auth');
      showToast('已发起 ChatGPT 授权');
    } catch (err) { showToast(err.message || '请检查网络连接'); }
  });
  q('#s-acct-usage').addEventListener('click', () => uiAction('account-usage'));

  qa('#s-presets .s-chip').forEach(chip => chip.addEventListener('click', () => {
    const p = PRESETS[Number(chip.dataset.preset)];
    if (!p) return;
    q('#s-api-name').value = p.name;
    q('#s-api-endpoint').value = p.endpoint;
    q('#s-api-model').value = p.model;
    const sw = q('#s-api-reasoning');
    sw.classList.toggle('on', p.reasoning);
    sw.setAttribute('aria-checked', String(p.reasoning));
    showToast(`已填入 ${p.label} 预设`);
  }));

  q('#s-api-reasoning').addEventListener('click', e => {
    const sw = e.currentTarget;
    const next = !sw.classList.contains('on');
    sw.classList.toggle('on', next);
    sw.setAttribute('aria-checked', String(next));
  });

  q('#s-fetch-models').addEventListener('click', async () => {
    const endpoint = q('#s-api-endpoint').value.trim();
    const key = q('#s-api-key').value.trim();
    if (!endpoint) { showToast('请先填写接口地址'); return; }
    showToast('正在获取模型列表…');
    try {
      const res = await providers.models({ endpoint, key });
      const list = Array.isArray(res?.models) ? res.models : (Array.isArray(res) ? res : []);
      fetchedModels = list.map(m => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
      const box = q('#s-fetched-models');
      if (!fetchedModels.length) { showToast('未拉取到模型，请手动填写'); return; }
      box.style.display = 'flex';
      box.innerHTML = fetchedModels.slice(0, 24).map(m => `<button type="button" class="s-chip" data-pick-m="${esc(m)}">${esc(m)}</button>`).join('');
      box.querySelectorAll('[data-pick-m]').forEach(b => b.addEventListener('click', () => {
        q('#s-api-model').value = b.dataset.pickM;
        showToast(`已选择 ${b.dataset.pickM}`);
      }));
      showToast(`获取到 ${fetchedModels.length} 个模型`);
    } catch (err) {
      showToast('获取失败：' + (err.message || '请检查地址与 Key'));
    }
  });

  q('#s-api-save').addEventListener('click', () => {
    const name = q('#s-api-name').value.trim() || '自定义 API';
    const endpoint = q('#s-api-endpoint').value.trim();
    const model = q('#s-api-model').value.trim();
    const key = q('#s-api-key').value.trim();
    const reasoning = q('#s-api-reasoning').classList.contains('on');
    if (!endpoint || !model) { showToast('请填写接口地址与模型 ID'); return; }
    try {
      const p = providers.upsert({ name, endpoint, model, key, reasoning, vision: reasoning });
      providers.select(p.id);
      renderProviders();
      showToast(`已启用 ${p.name}`);
    } catch (err) { showToast(err.message); }
  });

  q('#s-open-context')?.addEventListener('click', () => openContext?.());
  qa('#s-search-policy button').forEach(b => b.addEventListener('click', () => {
    searchPolicy = b.dataset.val;
    qa('#s-search-policy button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('search-policy', { enabled: searchPolicy === 'on' });
    const cv = q('#s-home-chat-val');
    if (cv) cv.textContent = searchPolicy === 'on' ? '联网开' : '联网关';
    showToast(`搜索策略已设为：${b.textContent}`);
  }));
  qa('#s-agent-policy button').forEach(b => b.addEventListener('click', () => {
    agentPolicy = b.dataset.val;
    qa('#s-agent-policy button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('agent-policy', { enabled: agentPolicy === 'strict' });
    showToast(`Agent 协议已设为：${b.textContent}模式`);
  }));

  q('#s-gw-toggle').addEventListener('click', e => {
    const on = e.currentTarget.classList.contains('on');
    uiAction(on ? 'stop' : 'start');
    showToast(on ? '正在停止本机接口…' : '正在启动本机接口…');
  });
  q('#s-gw-inspect').addEventListener('click', () => { uiAction('inspect'); showToast('正在自检…'); });
  q('#s-gw-test').addEventListener('click', () => { uiAction('test'); showToast('正在执行接口自测…'); });
  qa('[data-copy-field]').forEach(b => b.addEventListener('click', () => {
    uiAction('copy', { field: b.dataset.copyField });
    showToast('已复制到剪贴板');
  }));

  q('#s-creator-sw')?.addEventListener('click', () => {
    const next = !getCreatorMode();
    setCreatorMode(next);
    syncCreatorMode();
    showToast(next ? '已开启创造模式：AI 可直接制作 MCP 插件与 Skill' : '已关闭创造模式');
  });
  q('#s-open-computer').addEventListener('click', () => openSurface('computer'));
  q('#s-open-browser').addEventListener('click', () => openSurface('browser'));
  q('#s-mcp-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-mcp-add-box');
    if (box) { box.hidden = !box.hidden; if (!box.hidden) q('#s-mcp-input')?.focus(); }
  });
  q('#s-skill-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-skill-add-box');
    const imp = q('#s-skill-import-box');
    if (imp) imp.hidden = true;
    if (box) { box.hidden = !box.hidden; if (!box.hidden) q('#s-skill-name')?.focus(); }
  });
  q('#s-skill-cancel')?.addEventListener('click', () => { const box = q('#s-skill-add-box'); if (box) box.hidden = true; });
  q('#s-skill-import-toggle')?.addEventListener('click', () => {
    const box = q('#s-skill-import-box');
    const add = q('#s-skill-add-box');
    if (add) add.hidden = true;
    if (box) box.hidden = !box.hidden;
  });
  q('#s-mcp-add').addEventListener('click', async () => {
    const raw = q('#s-mcp-input').value.trim();
    if (!raw) { showToast('请先输入 MCP 链接或启动命令'); return; }
    try {
      const parsed = parseMcpInput(raw);
      await extensions.save({ ...parsed, enabled: true });
      q('#s-mcp-input').value = '';
      const box = q('#s-mcp-add-box');
      if (box) box.hidden = true;
      showToast('已添加并启用 MCP 服务');
      await refreshExtensions();
    } catch (err) { showToast(err.message || 'MCP 配置格式无效'); }
  });
  q('#s-plugin-zip').addEventListener('click', () => uiAction('import-plugin'));
  q('#s-plugin-url-btn').addEventListener('click', async () => {
    const url = q('#s-plugin-url').value.trim();
    if (!url) { showToast('请输入 GitHub 或插件链接'); return; }
    try {
      await extensions.pluginFromUrl(url);
      q('#s-plugin-url').value = '';
      const box = q('#s-skill-import-box');
      if (box) box.hidden = true;
      showToast('已导入远程插件');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
  });
  q('#s-skill-save').addEventListener('click', async () => {
    const name = q('#s-skill-name').value.trim();
    const body = q('#s-skill-body').value.trim();
    if (!name || !body) { showToast('请填写技能名称和内容'); return; }
    try {
      await extensions.pluginFromText(name, body, true);
      q('#s-skill-name').value = '';
      q('#s-skill-body').value = '';
      const box = q('#s-skill-add-box');
      if (box) box.hidden = true;
      showToast('已保存并启用技能，对话将主动加载');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
  });
  qa('#s-builtin-skills [data-builtin-skill]').forEach(btn => btn.addEventListener('click', async () => {
    try {
      await extensions.builtinSkill(btn.dataset.builtinSkill);
      showToast(`已启用内置技能：${btn.textContent}`);
      await refreshExtensions();
    } catch (err) { showToast(err?.message || '启用失败'); }
  }));

  // App Control (Accessibility) bindings
  q('#s-ac-open-sys')?.addEventListener('click', () => uiAction('accessibility-settings'));
  q('#s-ac-refresh')?.addEventListener('click', () => { void refreshAppControl(); showToast('已刷新无障碍状态'); });
  q('#s-ac-consent')?.addEventListener('click', () => {
    appControlConsent = !appControlConsent;
    renderAppControl();
  });
  q('#s-ac-arm-btn')?.addEventListener('click', async () => {
    try {
      if (appControlStatus?.armed) {
        const res = await native('device.pause');
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, armed: false };
        showToast('已暂停 App 操控');
      } else {
        const res = await native('device.arm');
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, armed: true };
        showToast('已启用本次 App 操控');
      }
      renderAppControl();
    } catch (err) { showToast(err?.message || '操作失败'); }
  });
  q('#s-ac-search')?.addEventListener('input', e => {
    appControlQuery = e.currentTarget.value || '';
    renderAppControl();
  });
  q('#s-skill-reload')?.addEventListener('click', async () => {
    try {
      extensions.invalidate?.();
      await extensions.load();
      await refreshExtensions();
      showToast('已手动重载所有 Skill 与扩展');
    } catch (err) { showToast(err?.message || '重载失败'); }
  });
  q('#s-autopip-sw')?.addEventListener('click', () => {
    autoPipOn = !autoPipOn;
    try { localStorage.setItem('inkvoy-auto-pip', autoPipOn ? '1' : '0'); } catch {}
    syncAutoPip();
    uiAction('auto-pip', { enabled: autoPipOn });
    showToast(autoPipOn ? '已开启切出自动小窗' : '已关闭自动小窗');
  });
  q('#s-enter-pip-now')?.addEventListener('click', () => uiAction('enter-pip'));

  // Search API config bindings
  q('#s-search-provider')?.addEventListener('change', e => {
    const val = e.currentTarget.value;
    const epWrap = q('#s-search-ep-wrap');
    if (epWrap) epWrap.hidden = (val !== 'custom' && val !== 'deepseek');
  });
  q('#s-search-save')?.addEventListener('click', () => {
    const provider = q('#s-search-provider')?.value || 'deepseek';
    const apiKey = q('#s-search-key')?.value.trim() || '';
    const endpoint = q('#s-search-ep')?.value.trim() || '';
    providers.setSearchConfig?.({ provider, apiKey, endpoint });
    renderSearchConfig();
    showToast('已保存联网搜索 API 配置');
  });
  q('#s-search-test')?.addEventListener('click', async () => {
    const provider = q('#s-search-provider')?.value || 'deepseek';
    const apiKey = q('#s-search-key')?.value.trim() || '';
    const endpoint = q('#s-search-ep')?.value.trim() || '';
    showToast('正在测试搜索接口…');
    try {
      const res = await providers.search('test-' + Date.now(), 'Inkvoy Android', '', { provider, apiKey, endpoint });
      if (res && Array.isArray(res.results)) showToast(`测试成功：返回 ${res.results.length} 条结果`);
      else showToast('请先填写有效的搜索 API 密钥');
    } catch (err) { showToast('测试失败：' + (err?.message || '请检查密钥或网络')); }
  });

  // Memory bindings
  q('#s-profile-save')?.addEventListener('click', () => {
    memory?.setAgentProfile?.(q('#s-agent-profile')?.value || '');
    showToast('已保存 Agent 指令');
  });
  q('#s-profile-reset')?.addEventListener('click', () => {
    memory?.resetAgentProfile?.();
    renderMemory();
    showToast('已重置为默认模板');
  });
  q('#s-mem-add')?.addEventListener('click', () => {
    const inp = q('#s-mem-input');
    const text = inp?.value.trim() || '';
    if (!text) { showToast('请输入记忆内容'); return; }
    try {
      memory?.add?.(text);
      inp.value = '';
      renderMemory();
      showToast('已添加记忆');
    } catch (err) { showToast(err?.message || '添加失败'); }
  });

  // LSP & Shizuku bindings
  q('#s-lsp-open')?.addEventListener('click', () => uiAction('open-lsposed'));
  q('#s-lsp-patch')?.addEventListener('click', () => uiAction('open-lspatch'));
  q('#s-lsp-refresh')?.addEventListener('click', () => { void refreshLsp(); showToast('正在重新扫描 LSPosed 框架…'); });
  q('#s-shizuku-auth')?.addEventListener('click', async () => {
    try {
      const res = await native('shizuku.request');
      showToast(res?.message || '已发起 Shizuku 授权');
      setTimeout(() => { void refreshShizuku(); }, 1200);
      setTimeout(() => { void refreshShizuku(); }, 3000);
    } catch (e) {
      showToast('申请授权失败：' + (e?.message || '请确认 Shizuku 正在运行'));
    }
  });
  q('#s-shizuku-open')?.addEventListener('click', () => uiAction('open-shizuku'));
  q('#s-shizuku-refresh')?.addEventListener('click', () => { void refreshShizuku(); showToast('已刷新 Shizuku 状态'); });
  q('#s-shizuku-sw')?.addEventListener('click', () => {
    shizukuEnabled = !shizukuEnabled;
    try { localStorage.setItem('inkvoy-shizuku-enabled', shizukuEnabled ? '1' : '0'); } catch {}
    void refreshShizuku();
    showToast(shizukuEnabled ? '已启用 Shizuku Shell 增强' : '已关闭 Shizuku 增强');
  });

  q('#s-ac-clear')?.addEventListener('click', async () => {
    try {
      const res = await native('device.configure', { packages: [] });
      if (res && typeof res === 'object') appControlStatus = res;
      else appControlStatus = { ...appControlStatus, allowedPackages: [], armed: false };
      renderAppControl();
      showToast('已清空允许列表');
    } catch (err) { showToast(err?.message || '清空失败'); }
  });

  q('#s-env-refresh').addEventListener('click', () => void refreshEnv());
  q('#s-env-test').addEventListener('click', async () => {
    try { const r = await native('runtime.test'); showToast(r.ok ? '本机环境测试通过' : (r.error || '测试未通过')); }
    catch (err) { showToast(err.message); }
  });
  q('#s-env-packages').addEventListener('click', () => uiAction('runtime-packages'));
  q('#s-env-import').addEventListener('click', () => uiAction('runtime-import'));
  q('#s-env-download').addEventListener('click', () => uiAction('runtime-download'));
  q('#s-proc-refresh').addEventListener('click', () => void refreshProcesses());
  q('#s-chg-refresh').addEventListener('click', () => void refreshChanges());

  qa('#s-theme-seg button').forEach(b => b.addEventListener('click', () => {
    setTheme(b.dataset.val);
    syncThemeSeg();
  }));
  qa('#s-scale-seg button').forEach(b => b.addEventListener('click', () => {
    uiScale = b.dataset.val;
    qa('#s-scale-seg button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('ui-scale', { value: Number(uiScale) });
    document.documentElement.style.fontSize = `${Number(uiScale)}%`;
    showToast(`显示比例已设为：${b.textContent}`);
  }));
  qa('#s-orient-seg button').forEach(b => b.addEventListener('click', () => {
    orientation = b.dataset.val;
    qa('#s-orient-seg button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('orientation', { mode: orientation });
    showToast(`屏幕方向已设为：${b.textContent}`);
  }));
  q('#s-fullscreen-sw').addEventListener('click', e => {
    fullscreenOn = !fullscreenOn;
    e.currentTarget.classList.toggle('on', fullscreenOn);
    e.currentTarget.setAttribute('aria-checked', String(fullscreenOn));
    uiAction('fullscreen', { enabled: fullscreenOn });
  });
  qa('[data-perm]').forEach(b => b.addEventListener('click', () => uiAction(b.dataset.perm)));
  q('#s-export-chat').addEventListener('click', () => {
    const id = getSessionId?.();
    if (id) uiAction('export-chat', { id });
    else showToast('当前没有可导出的会话');
  });
  q('#s-reset-conv').addEventListener('click', () => { uiAction('reset-conversations'); showToast('已重置网页会话关联'); });

  renderProviders();
  renderBridge();
  syncThemeSeg();
  renderSearchConfig();
  renderMemory();
  syncAutoPip();


  // === Official Website Hub & Announcements ===
  function renderHubView(data) {
    const urlInput = q('#s-hub-url');
    if (urlInput && !urlInput.value) urlInput.value = getHubUrl();
    const statusPill = q('#s-hub-status');
    const verTitle = q('#s-hub-ver-title');
    const verSub = q('#s-hub-ver-sub');
    const verPill = q('#s-hub-ver-pill');
    const homeVal = q('#s-home-hub-val');
    const listEl = q('#s-hub-ann-list');
    if (statusPill) {
      if (!data) { statusPill.textContent = '未同步'; statusPill.className = 's-ext-pill muted'; }
      else if (data.ok) { statusPill.textContent = '已联动'; statusPill.className = 's-ext-pill ok'; }
      else { statusPill.textContent = '连接失败'; statusPill.className = 's-ext-pill warn'; }
    }
    const lv = data && data.latestVersion;
    if (verTitle && verSub && verPill) {
      if (lv && lv.version) {
        if (data.hasUpdate) {
          verTitle.textContent = `发现新版本 v${lv.version}（当前 v${CURRENT_APP_VERSION}）`;
          verSub.textContent = lv.notes || (lv.changelog || []).slice(0, 2).join(' · ') || '点击下方直接下载新版 APK';
          verPill.textContent = `新版 v${lv.version}`;
          verPill.className = 's-ext-pill ok';
          if (homeVal) homeVal.textContent = `有新版 v${lv.version}`;
        } else {
          verTitle.textContent = `已是最新版本 v${CURRENT_APP_VERSION}`;
          verSub.textContent = lv.releasedAt ? `官网最新构建日期：${lv.releasedAt}` : '当前客户端与官网最新版本一致';
          verPill.textContent = '最新';
          verPill.className = 's-ext-pill ok';
          if (homeVal) homeVal.textContent = `v${CURRENT_APP_VERSION}`;
        }
      } else {
        verTitle.textContent = `当前版本 v${CURRENT_APP_VERSION}`;
        verSub.textContent = (data && data.error) ? `同步失败：${data.error}` : '点击“保存并同步”拉取官网最新版本与公告';
        verPill.textContent = `v${CURRENT_APP_VERSION}`;
        verPill.className = 's-ext-pill muted';
      }
    }
    if (listEl) {
      const anns = (data && Array.isArray(data.announcements)) ? data.announcements : [];
      if (!anns.length) {
        listEl.innerHTML = `<div class="s-empty-hint">${data && !data.ok ? '暂未连接到官网，请检查服务器地址或网络' : '暂无官网公告'}</div>`;
      } else {
        listEl.innerHTML = anns.map(a => {
          const lines = String(a.content || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
          const body = lines.length > 1
            ? `<ul class="s-ann-bullets">${lines.map(ln => `<li>${esc(ln.replace(/^\d+[\.、]\s*/, ''))}</li>`).join('')}</ul>`
            : `<p class="s-ann-para">${esc(a.content || '')}</p>`;
          return `
            <article class="s-hub-ann-card">
              <div class="s-hub-ann-top">
                <span class="s-hub-ann-tag ${a.pinned ? 'is-pin' : ''}">${esc(a.tag || '公告')}</span>
                <span class="s-hub-ann-date">${esc(a.date || '')}</span>
              </div>
              <h4 class="s-hub-ann-title">${esc(a.title || '未命名公告')}</h4>
              <div class="s-hub-ann-body">${body}</div>
            </article>`;
        }).join('');
      }
    }
  }

  q('#s-hub-sync')?.addEventListener('click', async () => {
    const raw = q('#s-hub-url')?.value || '';
    setHubUrl(raw);
    const pill = q('#s-hub-status');
    if (pill) { pill.textContent = '同步中…'; pill.className = 's-ext-pill muted'; }
    const res = window.inkvoyHubSync ? await window.inkvoyHubSync({ url: raw }) : null;
    renderHubView(res);
    toast(res && res.ok ? '已从官网同步公告与版本信息' : `同步失败：${res?.error || '无法连接'}`);
  });
  q('#s-hub-open-site')?.addEventListener('click', () => {
    const u = setHubUrl(q('#s-hub-url')?.value || getHubUrl());
    uiAction('open-url', { url: u });
  });
  q('#s-hub-download-apk')?.addEventListener('click', () => {
    const cached = getCachedHubData();
    const apkUrl = cached?.latestVersion?.apkUrl || `${getHubUrl()}/downloads/inkvoy-latest.apk`;
    uiAction('open-url', { url: apkUrl });
  });
  q('#s-hub-restore-ann')?.addEventListener('click', () => {
    clearDismissedAnnouncements();
    if (window.inkvoyHubSync) void window.inkvoyHubSync();
    toast('已恢复所有公告提示');
  });
  window.addEventListener('inkvoy-hub-updated', (e) => renderHubView(e.detail));

  // === v1.2.2 Preferences Sync (Toast Style, Approval Mode, Presets, Custom Prompt, INKVOY.md) ===
  function renderV122Prefs() {
    const prefs = loadPrefs();
    qa('#s-toast-style-grid .s-toast-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.toastStyle === prefs.toastStyle);
    });
    qa('#s-approval-seg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === prefs.commandApprovalMode);
    });
    const gSw = q('#s-guide-sw');
    if (gSw) {
      gSw.classList.toggle('on', !!prefs.autoLoadProjectGuide);
      gSw.setAttribute('aria-checked', String(!!prefs.autoLoadProjectGuide));
    }
    qa('#s-preset-grid .s-preset-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === prefs.promptPreset);
    });
    const sysTa = q('#s-custom-sys-prompt');
    if (sysTa && document.activeElement !== sysTa) {
      sysTa.value = prefs.customPrompt || '';
    }
    const slBox = q('#s-slash-list');
    if (slBox) {
      const list = Array.isArray(prefs.customSlash) ? prefs.customSlash : [];
      if (!list.length) {
        slBox.innerHTML = '<div class="s-row-sub" style="padding:4px 0">暂无自定义指令，可在上方添加并在对话框输入 / 触发</div>';
      } else {
        slBox.innerHTML = list.map((it, idx) => (
          `<div class="s-slash-row">` +
          `<div class="s-slash-info"><strong>${esc(it.cmd)}</strong><span>${esc(it.label || '')}</span><small>${esc((it.prompt || '').slice(0, 80))}</small></div>` +
          `<button type="button" class="s-pill" data-del-slash="${idx}">删除</button>` +
          `</div>`
        )).join('');
      }
    }
  }
  q('#s-toast-style-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.s-toast-option[data-toast-style]');
    if (!btn) return;
    const style = btn.dataset.toastStyle;
    savePrefs({ toastStyle: style });
    renderV122Prefs();

    const label = btn.querySelector('.s-toast-opt-title')?.textContent || style;
    toast(`已切换 Toast 风格：${label}`, { style, type: 'success' });
  });
  q('#s-approval-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-val]');
    if (!btn) return;
    const mode = btn.dataset.val;
    savePrefs({ commandApprovalMode: mode });
    renderV122Prefs();
    toast(mode === 'confirm' ? '已开启高危命令审核模式' : '已切换为免审核极速模式');
  });
  q('#s-guide-sw')?.addEventListener('click', () => {
    const next = !loadPrefs().autoLoadProjectGuide;
    savePrefs({ autoLoadProjectGuide: next });
    renderV122Prefs();
    toast(next ? '已开启项目 INKVOY.md 自动加载' : '已关闭项目 INKVOY.md 自动加载');
  });
  q('#s-preset-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.s-preset-chip[data-preset]');
    if (!btn) return;
    const preset = btn.dataset.preset;
    savePrefs({ promptPreset: preset });
    renderV122Prefs();
    const label = btn.querySelector('strong')?.textContent || preset;
    toast(`AI 模式已切换：${label}`);
  });
  q('#s-custom-sys-save')?.addEventListener('click', () => {
    const val = (q('#s-custom-sys-prompt')?.value || '').trim();
    savePrefs({ customPrompt: val });
    toast(val ? '全局附加系统提示词已保存' : '已清空全局附加提示词');
  });
  q('#s-custom-sys-clear')?.addEventListener('click', () => {
    if (q('#s-custom-sys-prompt')) q('#s-custom-sys-prompt').value = '';
    savePrefs({ customPrompt: '' });
    toast('已清空全局附加提示词');
  });
  q('#s-slash-add')?.addEventListener('click', () => {
    let cmd = (q('#s-slash-cmd')?.value || '').trim();
    const label = (q('#s-slash-label')?.value || '').trim();
    const prompt = (q('#s-slash-prompt')?.value || '').trim();
    if (!cmd || !prompt) { toast('请填写指令名和提示词内容'); return; }
    if (!cmd.startsWith('/')) cmd = '/' + cmd;
    cmd = cmd.replace(/\s+/g, '-').slice(0, 24);
    const prefs = loadPrefs();
    const next = [...(prefs.customSlash || []).filter((x) => x.cmd !== cmd), { cmd, label: label || cmd.slice(1), desc: prompt.slice(0, 28), prompt }];
    savePrefs({ customSlash: next });
    if (q('#s-slash-cmd')) q('#s-slash-cmd').value = '';
    if (q('#s-slash-label')) q('#s-slash-label').value = '';
    if (q('#s-slash-prompt')) q('#s-slash-prompt').value = '';
    renderV122Prefs();
    toast(`已添加自定义指令 ${cmd}`);
  });
  q('#s-slash-list')?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-slash]');
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.delSlash);
    const prefs = loadPrefs();
    const next = (prefs.customSlash || []).filter((_, i) => i !== idx);
    savePrefs({ customSlash: next });
    renderV122Prefs();
    toast('已删除自定义指令');
  });
  window.addEventListener('inkvoy-prefs-changed', renderV122Prefs);
  renderV122Prefs();

  // === v1.2.2 SOCKS5 / HTTP Proxy & Split-Routing Controls ===
  let proxyState = { mode: 'system', host: '127.0.0.1', port: 0, username: '', password: '', aiDirect: true, browserProxy: true };
  function syncProxyUi(cfg) {
    if (cfg && typeof cfg === 'object') proxyState = { ...proxyState, ...cfg };
    qa('#s-proxy-mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.val === proxyState.mode));
    if (q('#s-proxy-host')) q('#s-proxy-host').value = proxyState.host || '127.0.0.1';
    if (q('#s-proxy-port')) q('#s-proxy-port').value = proxyState.port > 0 ? String(proxyState.port) : '';
    if (q('#s-proxy-user')) q('#s-proxy-user').value = proxyState.username || '';
    if (q('#s-proxy-pass')) q('#s-proxy-pass').value = proxyState.password || '';
    const authWrap = q('#s-proxy-auth-wrap');
    if (authWrap) authWrap.hidden = proxyState.mode !== 'socks5';
    const aiSw = q('#s-proxy-aidirect-sw');
    if (aiSw) { aiSw.classList.toggle('on', !!proxyState.aiDirect); aiSw.setAttribute('aria-checked', String(!!proxyState.aiDirect)); }
    const brSw = q('#s-proxy-browser-sw');
    if (brSw) { brSw.classList.toggle('on', !!proxyState.browserProxy); brSw.setAttribute('aria-checked', String(!!proxyState.browserProxy)); }
    const homeVal = q('#s-home-proxy-val');
    if (homeVal) {
      homeVal.textContent = proxyState.mode === 'socks5'
        ? `S5 :${proxyState.port || ''}`
        : proxyState.mode === 'http_proxy'
          ? `HTTP :${proxyState.port || ''}`
          : '直连';
    }
    const sub = q('#s-proxy-status-sub');
    if (sub) {
      if (proxyState.mode === 'system') sub.textContent = '当前为原生直连模式';
      else sub.textContent = `${proxyState.mode === 'socks5' ? 'SOCKS5' : 'HTTP'} ${proxyState.host}:${proxyState.port} · ${proxyState.aiDirect ? 'AI 直连' : '全局代理'}`;
    }
  }
  async function refreshProxyConfig() {
    try {
      const cfg = await native('network.status', {});
      syncProxyUi(cfg);
    } catch {}
  }
  q('#s-proxy-mode-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-val]');
    if (!btn) return;
    proxyState.mode = btn.dataset.val;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-aidirect-sw')?.addEventListener('click', () => {
    proxyState.aiDirect = !proxyState.aiDirect;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-browser-sw')?.addEventListener('click', () => {
    proxyState.browserProxy = !proxyState.browserProxy;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-save')?.addEventListener('click', async () => {
    const payload = {
      mode: proxyState.mode,
      host: (q('#s-proxy-host')?.value || '127.0.0.1').trim(),
      port: Number(q('#s-proxy-port')?.value || 0),
      username: (q('#s-proxy-user')?.value || '').trim(),
      password: q('#s-proxy-pass')?.value || '',
      aiDirect: !!proxyState.aiDirect,
      browserProxy: !!proxyState.browserProxy
    };
    try {
      const saved = await native('network.save', payload);
      syncProxyUi(saved);
      const msg = saved.mode === 'system'
        ? '已恢复原生直连'
        : `代理已保存并生效（${saved.webViewProxyApplied ? 'Chromium 原生代理已接管' : '拦截代理模式'} · ${saved.aiDirect ? 'AI 直连' : '全局代理'}）`;
      if (q('#s-proxy-diag')) q('#s-proxy-diag').textContent = msg;
      toast(msg);
    } catch (err) {
      const em = err?.message || '保存代理失败';
      if (q('#s-proxy-diag')) q('#s-proxy-diag').textContent = em;
      toast(em);
    }
  });
  q('#s-proxy-test')?.addEventListener('click', async () => {
    const diag = q('#s-proxy-diag');
    if (diag) diag.textContent = '正在测试代理穿透与大陆直连延迟…';
    try {
      const res = await native('network.test', {});
      if (diag) diag.textContent = res?.message || '测试完成';
      toast(res?.ok ? '代理连通性测试通过' : (res?.message || '代理连接失败'));
    } catch (err) {
      if (diag) diag.textContent = err?.message || '测试失败';
      toast(err?.message || '测试失败');
    }
  });
  void refreshProxyConfig();
  renderHubView(getCachedHubData());

  return {
    refreshAll() {
      renderBridge();
      renderProviders();
      syncThemeSeg();
      if (activeView === 'models') void refreshAccounts();
      syncCreatorMode();
      renderSearchConfig();
      renderMemory();
      syncAutoPip();
      if (activeView === 'extensions') { void refreshExtensions(); void refreshAppControlStatusOnly(); }
      if (activeView === 'lsp') void refreshLsp();
      if (activeView === 'shizuku') void refreshShizuku();
      if (activeView === 'system') void refreshAppControlStatusOnly();
      if (activeView === 'appcontrol') void refreshAppControl();
      if (activeView === 'workspace') {
        void refreshEnv();
        void refreshProcesses();
        void refreshChanges();
      }
    },
    renderBridge,
    renderProviders,
    syncCreatorMode,
    renderMemory,
    setTab: openView,
    openView
  };
}
