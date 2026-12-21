// Static HTML shell templates for Studio main workspace and side rail.
// Extracted from js/ui/studio.js for modular maintainability.

import { svgIcon } from './icons.js';

export function buildSideRailHtml() {
  return `
      <div class="side-top-action">
        <button type="button" class="side-new-pill" id="btn-drawer-new">${svgIcon('plus', 'ic sm')}<span>新对话</span></button>
        <button type="button" class="side-import-pill" id="btn-drawer-import" title="从 JSON 文件恢复会话">${svgIcon('folder', 'ic sm')}<span>导入</span></button>
      </div>
      <div class="side-search-wrap">
        <input id="session-search" class="side-search" type="search" placeholder="搜索历史对话…">
      </div>
      <div class="session-list" id="session-list"></div>
  `;
}

export function buildStudioShellHtml(dark = false) {
  return `
    <header class="topbar">
      <div class="top-left">
        <button type="button" class="icon-btn" id="btn-sessions" aria-label="会话列表">${svgIcon('menu', 'ic sm')}</button>
      </div>
      <div class="topbar-title">
        <strong id="top-title">Inkvoy</strong>
        <button type="button" class="top-phase-pill" id="top-phase-pill" title="点击切换 Plan 只读规划 / Act 执行模式">Act</button>
      </div>
      <div class="top-right">
        <button type="button" class="icon-btn" id="btn-browser-quick" aria-label="专用浏览器">${svgIcon('globe', 'ic sm')}</button>
        <button type="button" class="icon-btn" id="btn-new-chat" aria-label="新建对话">${svgIcon('plus', 'ic sm')}</button>
        <button type="button" class="icon-btn" id="btn-theme" aria-label="切换浅色或深色主题">${svgIcon(dark ? 'sun' : 'moon', 'ic sm')}</button>
      </div>
    </header>

    <main class="pages">
      <section class="page active" id="page-chat">
        <div class="hub-ann-bar" id="hub-ann-bar" hidden>
          <span class="hub-ann-badge" id="hub-ann-badge">公告</span>
          <button type="button" class="hub-ann-title" id="hub-ann-open"></button>
          <button type="button" class="hub-ann-close" id="hub-ann-dismiss" aria-label="关闭公告">${svgIcon('x', 'ic xs')}</button>
        </div>
        <div class="qa-pager-bar" id="qa-pager" hidden>
          <div class="qa-pager">
            <button type="button" class="pager-btn" id="pager-prev" aria-label="上一页">${svgIcon('chevronUp', 'ic sm')}</button>
            <span class="pager-count" id="pager-count">1 / 1</span>
            <button type="button" class="pager-btn" id="pager-next" aria-label="下一页">${svgIcon('chevronDown', 'ic sm')}</button>
          </div>
        </div>
        <div class="chat-scroll" id="chat-scroll"><div class="chat-thread" id="chat-thread"></div></div>
        <div class="notice-bar" id="chat-notice" hidden>
          ${svgIcon('alert', 'ic sm')}<span class="grow" id="chat-notice-text"></span>
          <button type="button" class="btn" id="btn-notice-browser" hidden>${svgIcon('globe', 'ic sm')}<span>打开登录</span></button>
          <button type="button" class="btn primary" id="btn-switch-act" hidden><span>切回 Act 执行</span></button>
          <button type="button" class="btn" id="btn-retry">${svgIcon('refresh', 'ic sm')}<span>重试</span></button>
        </div>
        <div class="composer-wrap" id="composer-wrap">
          <button type="button" class="scroll-bottom-btn" id="btn-scroll-bottom" hidden aria-label="回到底部">${svgIcon('arrowDown', 'ic sm')}</button>
          <div class="tool-popover is-multilevel" id="tools-sheet" role="menu">
            <!-- LEVEL 1: 主菜单 -->
            <div class="menu-pane active" data-mpane="root">
              <button type="button" class="tool-pop-item is-nav" data-mgo="add">
                ${svgIcon('paperclip', 'ic sm')}
                <span>添加与快捷指令</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
              <button type="button" class="tool-pop-item is-nav" data-mgo="modes">
                ${svgIcon('layers', 'ic sm')}
                <span>模式与思考</span>
                <span class="menu-val" id="m-modes-val">Agent</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
              <button type="button" class="tool-pop-item is-nav" data-mgo="tools">
                ${svgIcon('terminal', 'ic sm')}
                <span>工作区与浏览器</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
              <button type="button" class="tool-pop-item is-nav" data-mgo="session">
                ${svgIcon('refresh', 'ic sm')}
                <span>会话与上下文</span>
                <span class="ctx-badge-pct" id="m-ctx-root-pct">0%</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
            </div>

            <!-- LEVEL 2A: 添加与快捷指令 -->
            <div class="menu-pane" data-mpane="add">
              <button type="button" class="menu-back-head" data-mback="root">
                ${svgIcon('arrowLeft', 'ic xs')}<span>添加与快捷指令</span>
              </button>
              <button type="button" class="tool-pop-item" id="btn-attach">${svgIcon('paperclip', 'ic sm')}<span>导入文件</span></button>
              <button type="button" class="tool-pop-item" id="btn-attach-img">${svgIcon('fileImage', 'ic sm')}<span>导入图片</span></button>
              <button type="button" class="tool-pop-item" id="menu-open-slash">${svgIcon('spark', 'ic sm')}<span>斜杠快捷指令</span><span class="menu-val">/</span></button>
            </div>

            <!-- LEVEL 2B: 模式与思考 -->
            <div class="menu-pane" data-mpane="modes">
              <button type="button" class="menu-back-head" data-mback="root">
                ${svgIcon('arrowLeft', 'ic xs')}<span>模式与思考</span>
              </button>
              <button type="button" class="tool-pop-item selected" id="toggle-agent">${svgIcon('layers', 'ic sm')}<span>Agent 模式</span><span class="micro-switch"></span></button>
              <button type="button" class="tool-pop-item" id="toggle-plan-mode">${svgIcon('shield', 'ic sm')}<span>Plan 只读规划</span><span class="micro-switch"></span></button>
              <button type="button" class="tool-pop-item" id="toggle-thinking">${svgIcon('wave', 'ic sm')}<span>深度思考</span><span class="micro-switch"></span></button>
              <button type="button" class="tool-pop-item is-nav" data-mgo="effort">
                ${svgIcon('sliders', 'ic sm')}
                <span>思考强度</span>
                <span class="menu-val" id="m-effort-val">关</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
              <button type="button" class="tool-pop-item" id="sheet-search">${svgIcon('search', 'ic sm')}<span>联网搜索</span><span class="ctx-badge-pct" id="pop-search-tag">原生</span><span class="micro-switch"></span></button>
              <button type="button" class="tool-pop-item" id="toggle-creator">${svgIcon('spark', 'ic sm')}<span>创造模式</span><span class="ctx-badge-pct">MCP/Skill</span><span class="micro-switch"></span></button>
              <button type="button" class="tool-pop-item is-nav" data-mgo="approval">
                ${svgIcon('shield', 'ic sm')}
                <span>命令审核策略</span>
                <span class="menu-val" id="pop-approval-tag">审核</span>
                <span class="menu-chev">${svgIcon('chevronRight', 'ic xs')}</span>
              </button>
            </div>

            <!-- LEVEL 2C: 工作区与浏览器 -->
            <div class="menu-pane" data-mpane="tools">
              <button type="button" class="menu-back-head" data-mback="root">
                ${svgIcon('arrowLeft', 'ic xs')}<span>工作区与浏览器</span>
              </button>
              <button type="button" class="tool-pop-item" id="sheet-terminal">${svgIcon('terminal', 'ic sm')}<span>本机终端</span></button>
              <button type="button" class="tool-pop-item" id="sheet-files">${svgIcon('folder', 'ic sm')}<span>文件管理</span></button>
              <button type="button" class="tool-pop-item" id="sheet-computer">${svgIcon('eye', 'ic sm')}<span>虚拟桌面 / 预览</span></button>
              <button type="button" class="tool-pop-item" id="sheet-browser">${svgIcon('globe', 'ic sm')}<span>DeepSeek 浏览器</span></button>
            </div>

            <!-- LEVEL 2D: 会话与上下文 -->
            <div class="menu-pane" data-mpane="session">
              <button type="button" class="menu-back-head" data-mback="root">
                ${svgIcon('arrowLeft', 'ic xs')}<span>会话与上下文</span>
              </button>
              <button type="button" class="tool-pop-item" id="sheet-compact">${svgIcon('refresh', 'ic sm')}<span>上下文管理</span><span class="ctx-badge-pct" id="pop-ctx-pct">0%</span></button>
              <button type="button" class="tool-pop-item" id="pop-quick-compact">${svgIcon('spark', 'ic sm')}<span>一键智能压缩</span></button>
              <button type="button" class="tool-pop-item" id="sheet-export-md">${svgIcon('download', 'ic sm')}<span>导出对话 Markdown</span></button>
            </div>

            <!-- LEVEL 3A: 思考强度 -->
            <div class="menu-pane" data-mpane="effort" id="effort-picker" role="group" aria-label="思考强度">
              <button type="button" class="menu-back-head" data-mback="modes">
                ${svgIcon('arrowLeft', 'ic xs')}<span>思考强度</span>
              </button>
              <button type="button" class="tool-pop-item effort-chip" data-effort="none"><span>关闭思考</span><span class="menu-check">${svgIcon('check', 'ic xs')}</span></button>
              <button type="button" class="tool-pop-item effort-chip" data-effort="low"><span>低强度（更快）</span><span class="menu-check">${svgIcon('check', 'ic xs')}</span></button>
              <button type="button" class="tool-pop-item effort-chip" data-effort="medium"><span>中强度（均衡）</span><span class="menu-check">${svgIcon('check', 'ic xs')}</span></button>
              <button type="button" class="tool-pop-item effort-chip" data-effort="high"><span>高强度（深度推理）</span><span class="menu-check">${svgIcon('check', 'ic xs')}</span></button>
            </div>

            <!-- LEVEL 3B: 命令审核策略 -->
            <div class="menu-pane" data-mpane="approval">
              <button type="button" class="menu-back-head" data-mback="modes">
                ${svgIcon('arrowLeft', 'ic xs')}<span>命令审核策略</span>
              </button>
              <button type="button" class="tool-pop-item approval-opt" data-approval="confirm">
                <span>高危命令审核</span>
                <span class="menu-check">${svgIcon('check', 'ic xs')}</span>
              </button>
              <button type="button" class="tool-pop-item approval-opt" data-approval="auto">
                <span>免审核极速模式</span>
                <span class="menu-check">${svgIcon('check', 'ic xs')}</span>
              </button>
            </div>
          </div>
          <div class="at-popover" id="at-menu" role="listbox" hidden></div>
          <div class="slash-popover" id="slash-menu" role="listbox" hidden></div>
          <form class="composer-box is-gemini" id="chat-form">
            <div class="composer-chips" id="composer-chips" hidden></div>
            <div class="composer-row">
              <button type="button" class="composer-lead-btn" id="btn-tools-sheet" aria-label="工具与模式">${svgIcon('plus', 'ic sm')}</button>
              <textarea class="composer-input" id="chat-input" rows="1" placeholder="" aria-label="输入消息"></textarea>
              <button type="submit" class="send-btn" id="btn-send" aria-label="发送">${svgIcon('send', 'ic sm')}</button>
            </div>
            <div class="composer-mode-pills" id="composer-mode-pills" hidden></div>
          </form>
        </div>
      </section>

      <section class="page" id="page-files"></section>

      <section class="page" id="page-terminal">
        <div class="fm-toolbar">
          <strong style="font-size:14px">本机终端</strong>
          <span class="grow"></span>
          <button type="button" class="btn primary" id="btn-term-start">${svgIcon('terminal', 'ic sm')}<span>启动本机 Shell</span></button>
          <button type="button" class="btn" id="btn-term-paste">粘贴</button>
          <button type="button" class="btn" id="btn-term-clear">清屏</button>
        </div>
        <div class="term-quick-bar" id="term-quick-bar" aria-label="工具链快捷操作">
          <button type="button" class="term-quick-pill" data-cmd="inkvoy_env">环境体检</button>
          <button type="button" class="term-quick-pill" data-cmd="inkvoy_install_python">安装 Python</button>
          <button type="button" class="term-quick-pill" data-cmd="inkvoy_clean">清理缓存</button>
          <button type="button" class="term-quick-pill" data-cmd="inkvoy_migrate_toolchain">迁移工具链</button>
          <button type="button" class="term-quick-pill" data-cmd="pwd && ls -la">查看目录</button>
        </div>
        <div class="term-host" id="term-host"></div>
      </section>

      <section class="page" id="page-browser">
        <div class="comp-topbar">
          <button type="button" class="comp-ic-btn" id="btn-browser-back" aria-label="返回对话">${svgIcon('arrowLeft', 'ic sm')}</button>
          <div class="comp-title-wrap">
            <span class="comp-title-main" id="browser-page-title">DeepSeek 专用浏览器</span>
            <span class="comp-title-sub">登录态仅保存在本机 WebView</span>
          </div>
          <button type="button" class="comp-chip-btn primary" id="btn-browser-inspect">${svgIcon('check', 'ic xs')}<span>检测登录</span></button>
        </div>
        <div id="browser-slot" style="flex:1;min-height:0;position:relative;background:transparent"></div>
      </section>

      <section class="page" id="page-computer">
        <div class="comp-topbar">
          <button type="button" class="comp-ic-btn" id="btn-computer-back" aria-label="返回对话">${svgIcon('arrowLeft', 'ic sm')}</button>
          <div class="comp-url-capsule">
            <span class="comp-url-ic">${svgIcon('globe', 'ic xs')}</span>
            <input id="comp-url-input" class="comp-url-input" type="url" inputmode="url" placeholder="输入网址、:5173 或搜索关键词" autocomplete="off" spellcheck="false">
            <button type="button" class="comp-url-go" id="btn-comp-go" aria-label="前往">${svgIcon('arrowRight', 'ic xs')}</button>
          </div>
          <button type="button" class="comp-chip-btn danger" id="btn-comp-takeover">接管</button>
        </div>

        <div id="computer-slot" style="flex:1;min-height:0;position:relative;background:transparent"></div>

        <div class="comp-script-box" id="comp-script-box">
          <div class="comp-panel-head">
            <span class="comp-panel-title">注入并执行 JavaScript</span>
            <button type="button" class="comp-chip-btn" id="btn-comp-script-close">收起</button>
          </div>
          <textarea id="comp-script-input" class="s-textarea" rows="3" placeholder="输入要在当前网页执行的 JavaScript…"></textarea>
          <div class="comp-panel-foot">
            <button type="button" class="comp-chip-btn primary" id="btn-comp-script-run">运行脚本</button>
          </div>
        </div>

        <div class="comp-devtools-drawer" id="comp-devtools-drawer" hidden>
          <div class="comp-dt-head">
            <div class="comp-dt-tabs" role="tablist">
              <button type="button" class="comp-dt-tab active" data-dttab="console" id="dt-tab-console">Console <span class="comp-dt-badge" id="dt-console-cnt">0</span></button>
              <button type="button" class="comp-dt-tab" data-dttab="network" id="dt-tab-network">Network <span class="comp-dt-badge" id="dt-net-cnt">0</span></button>
            </div>
            <div class="comp-dt-actions">
              <button type="button" class="s-pill" id="dt-refresh">刷新</button>
              <button type="button" class="s-pill" id="dt-clear">清空</button>
              <button type="button" class="s-pill primary" id="dt-send-ai">AI 排查</button>
              <button type="button" class="s-pill" id="dt-close">收起</button>
            </div>
          </div>
          <div class="comp-dt-body" id="comp-dt-body"></div>
        </div>

        <div class="comp-more-panel" id="comp-more-panel" hidden>
          <div class="comp-more-row">
            <span class="comp-more-lbl">本机端口</span>
            <button type="button" class="comp-chip-btn" id="btn-comp-5173">:5173</button>
            <button type="button" class="comp-chip-btn" id="btn-comp-3000">:3000</button>
            <span class="grow"></span>
            <button type="button" class="comp-chip-btn" id="btn-comp-desktop">桌面版</button>
            <button type="button" class="comp-chip-btn" id="btn-comp-script">脚本</button>
            <button type="button" class="comp-chip-btn" id="btn-comp-pip">小窗</button>
          </div>
        </div>

        <div class="comp-dock" role="toolbar" aria-label="AI 浏览器导航">
          <button type="button" class="comp-dock-btn" id="btn-comp-hist-back" aria-label="后退">${svgIcon('arrowLeft', 'ic sm')}</button>
          <button type="button" class="comp-dock-btn" id="btn-comp-hist-fwd" aria-label="前进">${svgIcon('arrowRight', 'ic sm')}</button>
          <button type="button" class="comp-dock-btn" id="btn-comp-reload" aria-label="刷新">${svgIcon('refresh', 'ic sm')}</button>
          <button type="button" class="comp-ask-btn" id="btn-comp-ask-ai">${svgIcon('spark', 'ic xs')}<span>AI 分析此页</span></button>
          <button type="button" class="comp-dock-btn" id="btn-comp-devtools" aria-label="DevTools">${svgIcon('terminal', 'ic sm')}</button>
          <button type="button" class="comp-dock-btn" id="btn-comp-more" aria-label="更多工具">${svgIcon('more', 'ic sm')}</button>
        </div>
      </section>

      <section class="page" id="page-settings"></section>
    </main>

    <nav class="bottom-nav" aria-label="主导航">
      <button type="button" data-nav="chat" class="active">${svgIcon('chat', 'ic sm')}<span>对话</span></button>
      <button type="button" data-nav="files">${svgIcon('folder', 'ic sm')}<span>文件</span></button>
      <button type="button" data-nav="terminal">${svgIcon('terminal', 'ic sm')}<span>终端</span></button>
      <button type="button" data-nav="settings">${svgIcon('settings', 'ic sm')}<span>设置</span></button>
    </nav>

        <div class="shell-dismiss" id="shell-dismiss" aria-hidden="true"></div>
    <div class="ctx-scrim" id="context-sheet" aria-hidden="true">
      <div class="ctx-sheet" role="dialog" aria-modal="true" aria-label="上下文管理">
        <div class="sheet-handle"></div>
        <div class="ctx-head">
          <h3>上下文管理</h3>
          <button type="button" class="icon-btn" id="ctx-close" aria-label="关闭">${svgIcon('close', 'ic sm')}</button>
        </div>
        <p class="ctx-model" id="ctx-model-line">当前模型 · 本机估算基准</p>
        <div class="ctx-meter-row">
          <span class="ctx-pct" id="ctx-pct">0%</span>
          <span class="ctx-tok" id="ctx-tok">0 / 1,000,000 tokens</span>
        </div>
        <div class="ctx-bar-track"><div class="ctx-bar-fill" id="ctx-bar-fill" style="width:0%"></div></div>
        <div class="ctx-grid" id="ctx-grid"></div>
        <div class="s-group">
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">上下文容量基准</div>
              <div class="s-row-sub">按当前模型窗口校正估算上限</div>
            </div>
          </div>
          <div class="ctx-limits" id="ctx-limits">
            <button type="button" class="s-chip" data-limit="16384">16K</button>
            <button type="button" class="s-chip" data-limit="32768">32K</button>
            <button type="button" class="s-chip" data-limit="65536">64K</button>
            <button type="button" class="s-chip" data-limit="131072">128K</button>
            <button type="button" class="s-chip" data-limit="262144">256K</button>
            <button type="button" class="s-chip" data-limit="1000000">1M</button>
          </div>
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">接近 78% 时自动压缩</div>
              <div class="s-row-sub">保留近期三轮，完整历史随时可恢复</div>
            </div>
            <button type="button" class="micro-switch on" id="ctx-auto-sw" role="switch" aria-checked="true"></button>
          </div>
        </div>
        <details class="ctx-summary" id="ctx-summary" hidden>
          <summary>查看当前压缩摘要</summary>
          <pre id="ctx-summary-text"></pre>
        </details>
        <div class="ctx-foot">
          <button type="button" class="s-pill" id="ctx-restore">恢复完整上下文</button>
          <button type="button" class="s-pill primary" id="ctx-compact">压缩历史</button>
        </div>
      </div>
    </div>
  `;
}
