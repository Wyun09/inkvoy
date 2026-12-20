import {randomUUID} from './platform.js';

const STORAGE_KEY = 'inkvoy-memory-v1';
const MAX_MEMORIES = 100;

export const DEFAULT_AGENT_PROFILE = `<!-- 自定义 Agent 风格与长期偏好，仅保存在本机并自动注入每次对话 -->
回复简洁直接，优先给出可执行的结论与代码，避免冗长客套。`;

export const MEMORY_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'save_memory',
      description: 'Save an enduring user preference, habit, device/environment fact, or ongoing project detail into persistent local memory (up to 100 facts) so future conversations remember it automatically. Keep each fact concise and concrete.',
      parameters: {
        type: 'object',
        properties: {
          fact: {type: 'string', minLength: 2, maxLength: 600, description: 'Concise factual statement to remember about the user or their preferences'},
        },
        required: ['fact'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_memory',
      description: 'Delete an outdated or incorrect memory fact by its id.',
      parameters: {
        type: 'object',
        properties: {
          id: {type: 'string', minLength: 1, maxLength: 80},
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
];

function loadRaw() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {agentProfile: '', memories: []};
    const parsed = JSON.parse(raw);
    return {
      agentProfile: typeof parsed.agentProfile === 'string' ? parsed.agentProfile : '',
      memories: Array.isArray(parsed.memories)
        ? parsed.memories
            .filter(m => m && typeof m.text === 'string' && m.text.trim())
            .slice(0, MAX_MEMORIES)
            .map(m => ({
              id: String(m.id || randomUUID()),
              text: m.text.trim().slice(0, 600),
              createdAt: Number(m.createdAt) || Date.now(),
            }))
        : [],
    };
  } catch {
    return {agentProfile: '', memories: []};
  }
}

export function createMemory({onChange = () => {}} = {}) {
  let state = loadRaw();

  function persist() {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
    onChange(snapshot());
  }

  function snapshot() {
    return {
      agentProfile: state.agentProfile,
      memories: state.memories.map(m => ({...m})),
      max: MAX_MEMORIES,
    };
  }

  function setAgentProfile(text) {
    state.agentProfile = String(text || '').slice(0, 8000);
    persist();
    return snapshot();
  }

  function resetAgentProfile() {
    state.agentProfile = DEFAULT_AGENT_PROFILE;
    persist();
    return snapshot();
  }

  function add(text) {
    const clean = String(text || '').trim().slice(0, 600);
    if (!clean) throw new Error('记忆内容不能为空');
    const existing = state.memories.find(m => m.text === clean);
    if (existing) return existing;
    if (state.memories.length >= MAX_MEMORIES) {
      throw new Error(`最多保存 ${MAX_MEMORIES} 条记忆，请先清理旧记忆`);
    }
    const item = {id: 'mem-' + randomUUID().slice(0, 8), text: clean, createdAt: Date.now()};
    state.memories.unshift(item);
    persist();
    return item;
  }

  function remove(id) {
    const before = state.memories.length;
    state.memories = state.memories.filter(m => m.id !== id);
    if (state.memories.length !== before) persist();
    return snapshot();
  }

  function clear() {
    state.memories = [];
    persist();
    return snapshot();
  }

  function promptBlock() {
    const parts = [];
    const prof = state.agentProfile.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (prof) {
      parts.push('User custom Agent instructions:\n' + prof);
    }
    if (state.memories.length) {
      const lines = state.memories.map(m => {
        const d = new Date(m.createdAt);
        const ds = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
        return `- [${m.id}] (${ds}) ${m.text}`;
      });
      parts.push('Saved user memories (apply naturally in responses; you may call save_memory/delete_memory to maintain them):\n' + lines.join('\n'));
    }
    return parts.length ? '\n\n' + parts.join('\n\n') : '';
  }

  const supports = name => name === 'save_memory' || name === 'delete_memory';

  async function run(_id, name, args) {
    if (name === 'save_memory') {
      const item = add(args.fact);
      return {ok: true, memory: item, total: state.memories.length, message: '已保存到本机记忆'};
    }
    if (name === 'delete_memory') {
      remove(args.id);
      return {ok: true, total: state.memories.length, message: '已删除该条记忆'};
    }
    throw new Error('未知记忆工具');
  }

  return {
    snapshot,
    setAgentProfile,
    resetAgentProfile,
    add,
    remove,
    clear,
    promptBlock,
    supports,
    run,
    cancel: () => false,
  };
}
