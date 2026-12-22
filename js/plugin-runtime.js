// Zero-dependency native V8 JS Plugin & Lifecycle Hook runtime for Inkvoy.
// Replaces heavy QuickJS runtimes by executing single-file JS plugins directly in V8.

const STORAGE_KEY = 'inkvoy-js-plugins-v1';

export const SAMPLE_PLUGIN_CODE = `// Inkvoy 原生 JS 插件示例（无需打包、零额外运行时）
exports.meta = {
  name: '时间戳与文本统计',
  version: '1.0.0',
  description: '提供当前精确时间与字数统计工具'
};

exports.tools = [
  {
    name: 'plugin_now_info',
    description: '返回当前设备本地时间、Unix 时间戳与 ISO 字符串',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async execute() {
      const now = new Date();
      return {
        ok: true,
        iso: now.toISOString(),
        unixMs: now.getTime(),
        local: now.toLocaleString()
      };
    }
  }
];

// 可选生命周期钩子：beforeSend / afterResponse / beforeTool / afterTool
exports.hooks = {
  beforeTool(ctx) {
    return ctx;
  }
};
`;

function safeParse(json, fallback) {
  try {
    const v = JSON.parse(json);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export function compilePluginModule(code, pluginId = 'plugin') {
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const fn = new Function('exports', 'module', String(code || ''));
  fn(exportsObj, moduleObj);
  const mod = moduleObj.exports || exportsObj;
  const meta = mod.meta && typeof mod.meta === 'object' ? mod.meta : {};
  const rawTools = Array.isArray(mod.tools) ? mod.tools : [];
  const tools = [];
  for (const t of rawTools) {
    if (!t || typeof t.name !== 'string' || !/^[a-zA-Z0-9_-]{2,64}$/.test(t.name) || typeof t.execute !== 'function') {
      continue;
    }
    tools.push({
      pluginId,
      name: t.name,
      description: String(t.description || `Plugin tool ${t.name}`).slice(0, 600),
      parameters: t.parameters && typeof t.parameters === 'object'
        ? t.parameters
        : { type: 'object', properties: {}, additionalProperties: false },
      execute: t.execute,
    });
  }
  const hooks = mod.hooks && typeof mod.hooks === 'object' ? mod.hooks : {};
  return { meta, tools, hooks };
}

export function createPluginRuntime({ storage = globalThis.localStorage } = {}) {
  let records = [];
  const compiled = new Map();

  function load() {
    try {
      const raw = storage?.getItem?.(STORAGE_KEY);
      const parsed = raw ? safeParse(raw, []) : [];
      records = Array.isArray(parsed) ? parsed : [];
    } catch {
      records = [];
    }
    recompileAll();
  }

  function persist() {
    try {
      storage?.setItem?.(STORAGE_KEY, JSON.stringify(records));
    } catch {}
  }

  function recompileAll() {
    compiled.clear();
    for (const rec of records) {
      if (!rec.enabled) continue;
      try {
        compiled.set(rec.id, compilePluginModule(rec.code, rec.id));
        rec.lastError = '';
      } catch (err) {
        rec.lastError = err?.message || String(err);
      }
    }
  }

  function list() {
    return records.map((r) => {
      const c = compiled.get(r.id);
      return {
        id: r.id,
        name: r.name || c?.meta?.name || r.id,
        version: r.version || c?.meta?.version || '1.0.0',
        description: r.description || c?.meta?.description || '',
        enabled: !!r.enabled,
        code: r.code || '',
        toolCount: c ? c.tools.length : 0,
        hookNames: c ? Object.keys(c.hooks).filter((k) => typeof c.hooks[k] === 'function') : [],
        lastError: r.lastError || '',
      };
    });
  }

  function save({ id, name, code, enabled = true }) {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) throw new Error('插件代码不能为空');
    const mod = compilePluginModule(cleanCode, id || 'plugin');
    const pid = id || ('plug-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));
    const entry = {
      id: pid,
      name: String(name || mod.meta?.name || pid).trim(),
      version: String(mod.meta?.version || '1.0.0'),
      description: String(mod.meta?.description || ''),
      enabled: !!enabled,
      code: cleanCode,
      lastError: '',
      updatedAt: Date.now(),
    };
    const idx = records.findIndex((r) => r.id === pid);
    if (idx >= 0) records[idx] = entry;
    else records.unshift(entry);
    persist();
    recompileAll();
    return list().find((x) => x.id === pid);
  }

  function toggle(id, enabled) {
    const rec = records.find((r) => r.id === id);
    if (!rec) return false;
    rec.enabled = !!enabled;
    persist();
    recompileAll();
    return true;
  }

  function remove(id) {
    const before = records.length;
    records = records.filter((r) => r.id !== id);
    if (records.length !== before) {
      persist();
      recompileAll();
      return true;
    }
    return false;
  }

  function getToolSchemas() {
    const out = [];
    const seen = new Set();
    for (const mod of compiled.values()) {
      for (const t of mod.tools) {
        if (seen.has(t.name)) continue;
        seen.add(t.name);
        out.push({
          type: 'function',
          function: {
            name: t.name,
            description: `[Plugin] ${t.description}`,
            parameters: t.parameters,
          },
        });
      }
    }
    return out;
  }

  function hasTool(name) {
    for (const mod of compiled.values()) {
      if (mod.tools.some((t) => t.name === name)) return true;
    }
    return false;
  }

  async function runTool(name, args, runtimeCtx = {}) {
    for (const mod of compiled.values()) {
      const tool = mod.tools.find((t) => t.name === name);
      if (tool) {
        const res = await tool.execute(args || {}, runtimeCtx);
        if (res && typeof res === 'object') return res;
        return { ok: true, result: res };
      }
    }
    throw new Error(`未找到已启用的插件工具：${name}`);
  }

  async function runHook(hookName, payload) {
    let current = payload;
    for (const mod of compiled.values()) {
      const fn = mod.hooks?.[hookName];
      if (typeof fn !== 'function') continue;
      try {
        const next = await fn(current);
        if (next !== undefined) current = next;
      } catch {
        // Isolate plugin hook errors so core chat loop never breaks
      }
    }
    return current;
  }

  load();
  return {
    list,
    save,
    toggle,
    remove,
    getToolSchemas,
    hasTool,
    runTool,
    runHook,
    SAMPLE_PLUGIN_CODE,
  };
}
