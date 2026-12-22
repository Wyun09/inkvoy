// Lightweight Automation Rules Engine (manual / interval / notification triggers).
// Runs cleanly alongside Android BridgeService & NotificationBridgeService with zero heavy graph UI.

const STORAGE_KEY = 'inkvoy-automations-v1';

export function createAutomationEngine({
  storage = globalThis.localStorage,
  pollNotifications = null,
  onTrigger = async () => {},
  onChange = () => {},
} = {}) {
  let rules = [];
  let timer = null;
  let runningRuleId = null;
  const seenNotifKeys = new Set();

  function load() {
    try {
      const raw = storage?.getItem?.(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      rules = Array.isArray(parsed) ? parsed : [];
    } catch {
      rules = [];
    }
  }

  function persist() {
    try {
      storage?.setItem?.(STORAGE_KEY, JSON.stringify(rules));
    } catch {}
    onChange(list());
  }

  function list() {
    return rules.map((r) => ({ ...r }));
  }

  function save(rule) {
    const name = String(rule?.name || '').trim();
    const prompt = String(rule?.prompt || '').trim();
    if (!name) throw new Error('规则名称不能为空');
    if (!prompt) throw new Error('执行指令不能为空');
    const triggerType = ['manual', 'interval', 'notification'].includes(rule?.triggerType)
      ? rule.triggerType
      : 'manual';
    const id = rule.id || ('auto-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5));
    const entry = {
      id,
      name,
      enabled: rule.enabled !== false,
      triggerType,
      intervalMinutes: Math.max(1, Math.min(1440, Number(rule.intervalMinutes) || 60)),
      notifPackage: String(rule.notifPackage || '').trim(),
      notifKeyword: String(rule.notifKeyword || '').trim(),
      prompt,
      lastRunAt: rule.lastRunAt || 0,
      lastStatus: rule.lastStatus || '',
    };
    const idx = rules.findIndex((r) => r.id === id);
    if (idx >= 0) rules[idx] = entry;
    else rules.unshift(entry);
    persist();
    return entry;
  }

  function toggle(id, enabled) {
    const r = rules.find((x) => x.id === id);
    if (!r) return false;
    r.enabled = !!enabled;
    persist();
    return true;
  }

  function remove(id) {
    const before = rules.length;
    rules = rules.filter((x) => x.id !== id);
    if (rules.length !== before) {
      persist();
      return true;
    }
    return false;
  }

  async function runNow(id, eventContext = null) {
    const rule = rules.find((x) => x.id === id);
    if (!rule) throw new Error('规则不存在');
    if (runningRuleId) throw new Error('已有自动化规则正在执行');
    runningRuleId = id;
    rule.lastRunAt = Date.now();
    rule.lastStatus = '运行中…';
    persist();
    try {
      await onTrigger(rule, eventContext);
      rule.lastStatus = '已完成';
    } catch (err) {
      rule.lastStatus = '失败：' + (err?.message || String(err)).slice(0, 60);
      throw err;
    } finally {
      runningRuleId = null;
      persist();
    }
  }

  async function tick() {
    if (runningRuleId) return;
    const now = Date.now();
    // 1. Interval triggers
    for (const r of rules) {
      if (!r.enabled || r.triggerType !== 'interval') continue;
      const dueMs = (r.intervalMinutes || 60) * 60 * 1000;
      if (!r.lastRunAt || now - r.lastRunAt >= dueMs) {
        try { await runNow(r.id, { trigger: 'interval' }); } catch {}
        return;
      }
    }
    // 2. Notification triggers
    const notifRules = rules.filter((r) => r.enabled && r.triggerType === 'notification');
    if (notifRules.length && typeof pollNotifications === 'function') {
      try {
        const res = await pollNotifications();
        const items = Array.isArray(res?.notifications) ? res.notifications : [];
        for (const n of items) {
          const sig = `${n.key || n.package}:${n.postedAt || 0}`;
          if (seenNotifKeys.has(sig)) continue;
          seenNotifKeys.add(sig);
          if (seenNotifKeys.size > 200) {
            const first = seenNotifKeys.values().next().value;
            seenNotifKeys.delete(first);
          }
          // Skip old notifications older than 90s
          if (n.postedAt && now - n.postedAt > 90000) continue;
          const pkgLow = String(n.package || '').toLowerCase();
          const appLow = String(n.appName || '').toLowerCase();
          const hay = `${n.title || ''} ${n.text || ''} ${n.appName || ''}`.toLowerCase();
          for (const r of notifRules) {
            const pkgOk = !r.notifPackage || pkgLow.includes(r.notifPackage.toLowerCase()) || appLow.includes(r.notifPackage.toLowerCase());
            const kwOk = !r.notifKeyword || hay.includes(r.notifKeyword.toLowerCase());
            if (pkgOk && kwOk) {
              await runNow(r.id, { trigger: 'notification', notification: n });
              return;
            }
          }
        }
      } catch {}
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { void tick(); }, 15000);
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  load();
  return { list, save, toggle, remove, runNow, tick, start, stop };
}
