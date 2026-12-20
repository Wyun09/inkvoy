import { svgIcon } from './icons.js';
import { parseMcpInput } from '../extension-input.js';

const PRESETS = [
  { label: 'DeepSeek', name: 'DeepSeek API', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat', reasoning: true, vision: false },
  { label: 'OpenAI', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', model: 'gpt-4o', reasoning: true, vision: true },
  { label: 'Anthropic', name: 'Anthropic', endpoint: 'https://api.anthropic.com/v1', model: 'claude-3-7-sonnet-latest', reasoning: true, vision: true },
  { label: 'OpenRouter', name: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-r1', reasoning: true, vision: true },
  { label: 'Ollama', name: 'Ollama', endpoint: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b', reasoning: false, vision: false }
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
  openContext
}) {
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
          <div class="s-sec-title">内置浏览器</div>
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
          </div>

          <div class="s-sec-title">MCP 工具服务 · <span id="s-mcp-count">添加或管理</span></div>
          <div class="s-group s-form-card">
            <div class="s-field">
              <div class="s-inline-input">
                <input id="s-mcp-input" placeholder="粘贴 MCP 链接、npx 命令或 JSON">
                <button type="button" class="s-pill primary" id="s-mcp-add">添加</button>
              </div>
            </div>
            <div id="s-mcp-list"></div>
          </div>

          <div class="s-sec-title">插件与技能 · <span id="s-plugin-count">导入或自建</span></div>
          <div class="s-group s-form-card">
            <div id="s-plugin-list"></div>
            <button type="button" class="s-row s-row-tap" id="s-plugin-zip">
              <span class="s-row-ic">${svgIcon('download', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">导入本地插件 ZIP</div></div>
              <span class="s-row-chev">${svgIcon('chevronRight', 'ic sm')}</span>
            </button>
            <div class="s-field">
              <label for="s-plugin-url">从 GitHub 链接导入</label>
              <div class="s-inline-input">
                <input id="s-plugin-url" placeholder="https://github.com/owner/repo">
                <button type="button" class="s-pill" id="s-plugin-url-btn">导入</button>
              </div>
            </div>
            <div class="s-field">
              <label for="s-skill-name">自建技能</label>
              <input id="s-skill-name" placeholder="技能名称">
              <textarea id="s-skill-body" class="s-textarea" rows="2" placeholder="输入技能指令内容…"></textarea>
              <div style="display:flex;justify-content:flex-end;margin-top:6px">
                <button type="button" class="s-pill primary" id="s-skill-save">保存</button>
              </div>
            </div>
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
            <button type="button" class="s-row s-row-tap" data-perm="accessibility-settings">
              <span class="s-row-ic">${svgIcon('sliders', 'ic sm')}</span>
              <div class="s-row-info"><div class="s-row-title">无障碍服务（远程操控）</div></div>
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
      </div>
    </div>
  `;

  const q = sel => container.querySelector(sel);
  const qa = sel => container.querySelectorAll(sel);

  function openView(viewId) {
    const target = VIEW_ALIASES[viewId] || viewId || 'home';
    activeView = target;
    qa('.s-view').forEach(v => v.classList.toggle('active', v.dataset.sview === target));
    const body = q('.s-body');
    if (body) body.scrollTop = 0;
    if (target === 'models') void refreshAccounts();
    if (target === 'extensions') void refreshExtensions();
    if (target === 'workspace') {
      void refreshEnv();
      void refreshProcesses();
      void refreshChanges();
    }
    if (target === 'display') syncThemeSeg();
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

  async function refreshExtensions() {
    const mcpBox = q('#s-mcp-list');
    const plugBox = q('#s-plugin-list');
    const mcpCnt = q('#s-mcp-count');
    const plgCnt = q('#s-plugin-count');
    const homeExtVal = q('#s-home-ext-val');
    try {
      const snap = await extensions.load();
      const totalExt = (snap.servers?.length || 0) + (snap.plugins?.length || 0);
      if (homeExtVal) homeExtVal.textContent = totalExt > 0 ? `${totalExt} 项` : '';
      if (mcpCnt) mcpCnt.textContent = snap.servers?.length ? `已添加 ${snap.servers.length} 项` : '添加或管理';
      if (plgCnt) plgCnt.textContent = snap.plugins?.length ? `已安装 ${snap.plugins.length} 个` : '导入或自建';
      if (mcpBox) {
        mcpBox.innerHTML = snap.servers?.length ? snap.servers.map(s => `
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">${esc(s.name || s.id)}</div>
              <div class="s-row-sub">${esc(s.url || s.command || 'MCP 服务')}</div>
            </div>
            <div class="s-row-actions">
              <button type="button" class="micro-switch ${s.enabled ? 'on' : ''}" data-mcp-tog="${esc(s.id)}" data-enabled="${s.enabled ? '1' : '0'}" role="switch" aria-checked="${!!s.enabled}"></button>
              <button type="button" class="s-pill danger" data-mcp-del="${esc(s.id)}">删</button>
            </div>
          </div>
        `).join('') : `<div class="s-empty">暂未添加 MCP 服务</div>`;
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
        plugBox.innerHTML = snap.plugins?.length ? snap.plugins.map(p => `
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">${esc(p.name || p.id)}</div>
              <div class="s-row-sub">${(p.skills || []).length} 个技能</div>
            </div>
            <div class="s-row-actions">
              <button type="button" class="micro-switch ${p.enabled ? 'on' : ''}" data-plg-tog="${esc(p.id)}" data-enabled="${p.enabled ? '1' : '0'}" role="switch" aria-checked="${!!p.enabled}"></button>
              <button type="button" class="s-pill danger" data-plg-del="${esc(p.id)}">删</button>
            </div>
          </div>
        `).join('') : '';
        plugBox.querySelectorAll('[data-plg-tog]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginToggle(b.dataset.plgTog, b.dataset.enabled !== '1'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
        plugBox.querySelectorAll('[data-plg-del]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginRemove(b.dataset.plgDel); showToast('已删除插件'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
      }
    } catch {
      if (mcpBox) mcpBox.innerHTML = `<div class="s-empty">扩展服务将在真机连接后加载</div>`;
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

  q('#s-open-computer').addEventListener('click', () => openSurface('computer'));
  q('#s-open-browser').addEventListener('click', () => openSurface('browser'));
  q('#s-mcp-add').addEventListener('click', async () => {
    const raw = q('#s-mcp-input').value.trim();
    if (!raw) { showToast('请先输入 MCP 链接或启动命令'); return; }
    try {
      const parsed = parseMcpInput(raw);
      await extensions.save(parsed);
      q('#s-mcp-input').value = '';
      showToast('已添加 MCP 服务');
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
      showToast('已导入远程插件');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
  });
  q('#s-skill-save').addEventListener('click', async () => {
    const name = q('#s-skill-name').value.trim();
    const body = q('#s-skill-body').value.trim();
    if (!name || !body) { showToast('请填写技能名称和内容'); return; }
    try {
      await extensions.pluginFromText(name, body);
      q('#s-skill-name').value = '';
      q('#s-skill-body').value = '';
      showToast('已保存自定义技能');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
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

  return {
    refreshAll() {
      renderBridge();
      renderProviders();
      syncThemeSeg();
      if (activeView === 'models') void refreshAccounts();
      if (activeView === 'extensions') void refreshExtensions();
      if (activeView === 'workspace') {
        void refreshEnv();
        void refreshProcesses();
        void refreshChanges();
      }
    },
    renderBridge,
    renderProviders,
    setTab: openView,
    openView
  };
}
