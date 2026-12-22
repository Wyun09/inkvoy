// Inkvoy v1.2.2 User Preferences — AI Prompt Presets, Command Approval Mode, Toast Styles & Slash Commands

const STORAGE_KEY = 'inkvoy.prefs.v1';

export const PROMPT_PRESETS = [
  {
    id: 'default',
    label: '标准全能',
    desc: '兼顾工程开发、逆向分析与问题排查，先查证再动手',
    prompt: ''
  },
  {
    id: 'dev',
    label: '高效开发',
    desc: '聚焦代码实现、构建与验证，少废话直接交付改动',
    prompt: 'Mode preference (Efficient Dev): Prioritize direct implementation, minimal diffs, and verified builds/tests. Avoid long theoretical preambles; state what changed and what was verified concisely.'
  },
  {
    id: 'security',
    label: '安全逆向',
    desc: '偏向 APK/ELF 静态分析、漏洞取证与协议拆解',
    prompt: 'Mode preference (Security & Reverse Engineering): Emphasize concrete evidence (file paths, hashes, symbols, offsets, call chains). Separate verified findings from hypotheses, and prefer non-destructive static inspection first.'
  },
  {
    id: 'concise',
    label: '极简直答',
    desc: '结论先行，三言两语给核心答案和可执行命令',
    prompt: 'Mode preference (Ultra-Concise): Lead directly with the answer or runnable command in as few sentences as possible. Skip background explanations unless explicitly asked.'
  },
  {
    id: 'deep',
    label: '深度剖析',
    desc: '适合架构设计、疑难排障，详细列出根因与权衡',
    prompt: 'Mode preference (Deep Analysis): Explain root causes, edge cases, trade-offs, and verification steps thoroughly while staying grounded in actual observed files and tool outputs.'
  }
];

export const TOAST_STYLES = [
  { id: 'crisp-white', label: '纯白质感', desc: '纯净白底配柔和悬浮阴影，与官网视觉统一' },
  { id: 'frosted-glass', label: '毛玻璃', desc: '通透高斯模糊背景与细腻高光边缘' },
  { id: 'translucent', label: '半透明轻雾', desc: '轻盈雾面半透明胶囊，不遮挡阅读视线' },
  { id: 'pill-accent', label: '语义胶囊', desc: '按成功/警告/错误自动着色的灵动胶囊' }
];

export const BUILTIN_SLASH_COMMANDS = [
  { cmd: '/env', label: '环境体检', desc: '运行 inkvoy_env 检查本机工具链', prompt: '请先在终端运行 `inkvoy_env`，把当前 Node、Python、Git、TLS 证书和工作目录状态简明汇总给我。' },
  { cmd: '/fix', label: '排查报错', desc: '结合当前项目定位并修复问题', prompt: '请检查当前项目相关文件和最近报错，定位根本原因并直接修复后验证结果。' },
  { cmd: '/review', label: '代码审查', desc: '扫描潜在 Bug、边界与安全隐患', prompt: '请审查当前项目的核心代码，按严重程度列出具体的 Bug、边界问题或安全隐患（带文件名和行号），并给出修复方案。' },
  { cmd: '/clean', label: '清理缓存', desc: '运行 inkvoy_clean 释放空间', prompt: '请在终端运行 `inkvoy_clean` 清理临时缓存并告诉我释放后的状态。' },
  { cmd: '/doc', label: '生成 INKVOY.md', desc: '为当前项目创建自动上下文说明', prompt: '请先浏览当前项目结构与构建脚本，然后在项目根目录创建一份精简实用的 `INKVOY.md`，记录项目架构、常用构建命令和注意事项。' },
  { cmd: '/summary', label: '进度总结', desc: '提炼当前已完成项与下一步', prompt: '请用简洁要点总结我们目前已完成的工作、修改过的关键文件，以及接下来建议处理的事项。' },
  { cmd: '/plan', label: '只读规划模式', desc: '切换到 Plan 模式，仅分析规划不改文件', prompt: '/plan', action: 'plan' },
  { cmd: '/act', label: '执行修改模式', desc: '切换到 Act 模式，允许读写与运行命令', prompt: '/act', action: 'act' },
  { cmd: '/undo', label: '撤回上轮修改', desc: '恢复上一轮 AI 修改或新建的文件并回退对话', prompt: '/undo', action: 'undo' }
];

const DEFAULT_PREFS = {
  promptPreset: 'default',
  customPrompt: '',
  autoLoadProjectGuide: true,
  dataSaver: true,
  commandApprovalMode: 'confirm', // 'confirm' | 'auto'
  toastStyle: 'crisp-white', // 'crisp-white' | 'frosted-glass' | 'translucent' | 'pill-accent'
  customSlash: []
};

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      customSlash: Array.isArray(parsed?.customSlash) ? parsed.customSlash : []
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(patch = {}) {
  const next = { ...loadPrefs(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent('inkvoy-prefs-changed', { detail: next }));
  } catch {}
  return next;
}

export function getSlashCommands() {
  const prefs = loadPrefs();
  const custom = (prefs.customSlash || [])
    .filter((x) => x && x.cmd && x.prompt)
    .map((x) => ({
      cmd: String(x.cmd).startsWith('/') ? String(x.cmd).trim() : '/' + String(x.cmd).trim(),
      label: String(x.label || x.cmd).trim(),
      desc: String(x.desc || '自定义指令').trim(),
      prompt: String(x.prompt).trim(),
      custom: true
    }));
  return [...BUILTIN_SLASH_COMMANDS, ...custom];
}

export function buildPreferencePrompt() {
  const prefs = loadPrefs();
  const blocks = [];
  const preset = PROMPT_PRESETS.find((p) => p.id === prefs.promptPreset);
  if (preset && preset.prompt) blocks.push(preset.prompt);
  const custom = String(prefs.customPrompt || '').trim();
  if (custom) {
    blocks.push('User global custom instructions (follow unless conflicting with core safety rules):\n' + custom.slice(0, 4000));
  }
  return blocks.length ? '\n\n' + blocks.join('\n\n') : '';
}

const HIGH_RISK_RULES = [
  { re: /(?:^|[;&|]\s*)rm\s+[^\n]*(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--no-preserve-root)/i, reason: '递归强制删除文件 (rm -rf)' },
  { re: /(?:^|[;&|]\s*)(?:mkfs|dd\s+if=|shred|wipefs)\b/i, reason: '底层磁盘/分区写入或擦除命令' },
  { re: />\s*\/dev\/(?:sd|mmc|block|null\s*&&\s*rm)/i, reason: '直接写入设备节点' },
  { re: /(?:^|[;&|]\s*)chmod\s+-R\s+777\b/i, reason: '递归开放全局可写权限 (chmod -R 777)' },
  { re: /(?:^|[;&|]\s*)git\s+(?:reset\s+--hard|clean\s+-[a-zA-Z]*f|push\s+[^\n]*--force)/i, reason: '不可逆 Git 重置或强制推送' },
  { re: /(?:^|[;&|]\s*)(?:pm\s+(?:uninstall|clear|disable-user)|reboot|svc\s+power|settings\s+put|rm\s+[^\n]*\/sdcard)/i, reason: '高危系统/应用或存储修改操作' },
  { re: /(?:^|[;&|]\s*)killall\b|(?:^|[;&|]\s*)pkill\s+-9\b/i, reason: '批量强制终止进程' }
];

export function detectHighRiskCommand(toolName, args) {
  if (toolName !== 'terminal' && toolName !== 'shizuku_shell') return null;
  const cmd = String(args?.command || '').trim();
  if (!cmd) return null;
  for (const rule of HIGH_RISK_RULES) {
    if (rule.re.test(cmd)) {
      return { command: cmd, reason: rule.reason, toolName };
    }
  }
  if (toolName === 'shizuku_shell') {
    return { command: cmd, reason: '通过 Shizuku 特权接口执行系统命令', toolName };
  }
  return null;
}

export function inferToastTone(msg, explicitTone) {
  if (explicitTone) return explicitTone;
  const s = String(msg || '');
  if (/(?:失败|错误|无法|无效|超时|拒绝|缺失|未找到|不能|报错)/.test(s)) return 'error';
  if (/(?:警告|注意|最多|已停止|已中止|已关闭|未启动|待同步|请先)/.test(s)) return 'warn';
  if (/(?:已|成功|完成|开启|保存|复制|连接|同步|恢复|下载|切换|置顶|导出)/.test(s)) return 'success';
  return 'info';
}
