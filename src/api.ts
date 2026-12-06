import {
  AgentTask,
  ChatMessage,
  EmotionState,
  LocalVoice,
  MemoryItem,
  ModelsDiscovery,
  Persona,
} from './types';

const API_BASE = 'http://127.0.0.1:8765';

export interface KokoroBase {
  id: string;
  label: string;
  accent: string;
  culture: string;
  gender: string;
}

export interface GlimmerStatus {
  state: 'idle' | 'starting' | 'checking' | 'downloading' | 'paused' | 'done' | 'error';
  item: string;
  done: number;
  total: number;
  speed: number;
  error: string;
  log: string[];
  ready: boolean;
  complete: boolean;
  missing: string[];
  base: string;
  server: string;
  addons: Record<string, string>;
  addons_repo: string;
  models_dir: string;
  download_bytes: number;
}

async function errorText(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body?.detail || `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    throw new Error(`API ${path} failed (${res.status})`);
  }
  return res.json();
}

export type SecretKind = 'password' | 'api_key' | 'connector' | 'card' | 'note';

export interface SecretItem {
  id: string;
  kind: SecretKind;
  label: string;
  meta: Record<string, any>;
  created: number;
  updated: number;
}

export interface CloudProvider {
  id: string;
  name: string;
  base_url: string;
  keys_url: string;
  enabled: boolean;
  has_key: boolean;
  status?: { ok: boolean; count?: number; error?: string } | null;
}

let secretTokenPromise: Promise<string | null> | null = null;

/** Calls for the secure store send the token only the desktop app can read (see backend/secret_store.py). */
async function secureFetch<T>(path: string, init?: RequestInit): Promise<T> {
  if (!secretTokenPromise) secretTokenPromise = window.museDesktop?.secretToken?.() ?? Promise.resolve(null);
  let token = await secretTokenPromise;
  if (!token) {
    secretTokenPromise = null; // backend may not have written it yet; try again next time
    throw new Error('The secure store only works inside the Balsada desktop app.');
  }
  const doFetch = (t: string) =>
    fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Balsada-Key': t, ...(init?.headers || {}) },
    });
  let res = await doFetch(token);
  if (res.status === 403 && window.museDesktop?.secretToken) {
    // Backend restarted with a new token file: re-read once.
    secretTokenPromise = window.museDesktop.secretToken();
    token = await secretTokenPromise;
    if (token) res = await doFetch(token);
  }
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

export const secure = {
  list: (kind?: SecretKind) =>
    secureFetch<{ items: SecretItem[]; available: boolean }>(`/api/secrets${kind ? `?kind=${kind}` : ''}`),
  save: (item: { kind: SecretKind; label: string; secret?: Record<string, string>; meta?: Record<string, any>; id?: string }) =>
    secureFetch<{ item: SecretItem }>('/api/secrets', { method: 'POST', body: JSON.stringify({ secret: {}, meta: {}, ...item }) }),
  reveal: (id: string) =>
    secureFetch<{ secret: Record<string, string> }>(`/api/secrets/${encodeURIComponent(id)}/reveal`, { method: 'POST' }),
  remove: (id: string) => secureFetch<{ ok: boolean }>(`/api/secrets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cliToggle: (id: string, enabled: boolean) =>
    secureFetch<{ providers: CliProvider[] }>(`/api/cli-providers/${id}`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  cliLogin: (id: string) => secureFetch<{ ok: boolean }>(`/api/cli-providers/${id}/login`, { method: 'POST' }),
  discordTest: (mode: 'bot' | 'webhook') =>
    secureFetch<{ ok: boolean; detail: string; servers?: { id: string; name: string }[] }>(`/api/connectors/discord/test?mode=${mode}`, { method: 'POST' }),
  discordChannels: (guildId: string) =>
    secureFetch<{ channels: { id: string; name: string }[] }>(`/api/connectors/discord/channels?guild_id=${encodeURIComponent(guildId)}`),
  discordMessages: (channelId: string, limit = 20) =>
    secureFetch<{ messages: { author: string; content: string; at: string }[] }>(
      `/api/connectors/discord/messages?channel_id=${encodeURIComponent(channelId)}&limit=${limit}`,
    ),
  discordSend: (body: { mode: 'bot' | 'webhook'; text: string; channel_id?: string; username?: string }) =>
    secureFetch<{ ok: boolean }>('/api/connectors/discord/send', { method: 'POST', body: JSON.stringify(body) }),
  providers: () => jsonFetch<{ providers: CloudProvider[] }>('/api/providers'),
  updateProvider: (id: string, patch: { enabled?: boolean; base_url?: string }) =>
    secureFetch<{ providers: CloudProvider[] }>(`/api/providers/${id}`, { method: 'POST', body: JSON.stringify(patch) }),
  testProvider: (id: string) =>
    secureFetch<{ ok: boolean; count?: number; sample?: string[]; error?: string }>(`/api/providers/${id}/test`, { method: 'POST' }),
};

export interface LmStudioStatus {
  installed: boolean;
  damaged: boolean;
  app: string | null;
  lms: string | null;
  server: boolean;
  starting: boolean;
  error: string;
  models: string[];
  autostart: boolean;
  downloads: { model: string; status: 'queued' | 'downloading' | 'done' | 'error'; progress: number; detail: string }[];
}

export interface CliProvider {
  id: string;
  name: string;
  installed: boolean;
  signed_in: boolean;
  enabled: boolean;
  login_hint: string;
  get_url: string;
}

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  source: 'core' | 'optional' | 'user';
  category: string;
  platforms: string[];
  tags: string[];
  license: string;
  supported: boolean;
  enabled: boolean;
}

export interface HfFile {
  file: string;
  name: string;
  size: number;
  parts: number;
  quant: string;
  downloaded: boolean;
  folder?: string;
}

export interface HfDownload {
  key: string;
  repo: string;
  file: string;
  name: string;
  status: 'queued' | 'checking' | 'downloading' | 'paused' | 'done' | 'error';
  progress: number;
  done: number;
  total: number;
  speed: number;
  detail: string;
}

export type ModelFit = 'gpu' | 'ram' | 'too_big' | 'unknown';
export interface CatalogModel {
  id: string;
  kind: 'chat' | 'image';
  name: string;
  blurb: string;
  repo: string;
  size: number;
  fit: ModelFit;
  downloaded?: boolean;
  file?: string;
  quant?: string;
  context?: number;
  files?: { name: string; folder: string; size: number }[];
  error?: string;
}
export interface ModelCatalog {
  chat: CatalogModel[];
  image: CatalogModel[];
  hardware: { ram: number; vram: number; gpu: string; image_dir: string };
  refreshing: boolean;
}

export interface ComputerActionEvent {
  type?: 'computer_action';
  action: 'search' | 'browse' | 'write_file' | 'run_python' | 'click' | 'type' | 'scroll' | 'idle';
  status: 'running' | 'done';
  tab: 'browser' | 'research' | 'files' | 'terminal';
  url?: string;
  title?: string;
  query?: string;
  results?: Array<{ title: string; url: string; snippet: string }>;
  path?: string;
  stdout?: string;
  stderr?: string;
  target?: string;
  value?: string;
  direction?: 'up' | 'down';
  label?: string;
  ts?: number;
}

export const api = {
  hfSearch: (q: string) =>
    jsonFetch<{ results: { id: string; downloads: number | null; likes: number | null; task?: string }[]; ram: number }>(
      `/api/hf/search?q=${encodeURIComponent(q)}`,
    ),
  hfFiles: (repo: string) =>
    jsonFetch<{ repo: string; files: HfFile[]; recommended: string; ram: number; image?: boolean; image_dir?: string }>(`/api/hf/files?repo=${encodeURIComponent(repo)}`),
  hfDownloads: () => jsonFetch<{ downloads: HfDownload[]; folder: string; ram: number }>('/api/hf/downloads'),
  hfDownload: (repo: string, file: string) =>
    jsonFetch<HfDownload>('/api/hf/download', { method: 'POST', body: JSON.stringify({ repo, file }) }),
  hfPause: (key: string) => jsonFetch<unknown>('/api/hf/pause', { method: 'POST', body: JSON.stringify({ key }) }),
  modelCatalog: (refresh = false) => jsonFetch<ModelCatalog>(`/api/models/catalog${refresh ? '?refresh=true' : ''}`),
  catalogDownload: (id: string) =>
    jsonFetch<HfDownload>('/api/models/catalog/download', { method: 'POST', body: JSON.stringify({ id }) }),
  catalogRemove: (id: string) =>
    jsonFetch<{ removed: string[] }>('/api/models/catalog/remove', { method: 'POST', body: JSON.stringify({ id }) }),
  cliProviders: () => jsonFetch<{ providers: CliProvider[] }>('/api/cli-providers'),
  lmStudio: () => jsonFetch<LmStudioStatus>('/api/lmstudio'),
  lmStudioStart: () => jsonFetch<LmStudioStatus>('/api/lmstudio/start', { method: 'POST' }),
  lmStudioDownload: (model: string) =>
    jsonFetch<LmStudioStatus['downloads'][number]>('/api/lmstudio/download', { method: 'POST', body: JSON.stringify({ model }) }),
  skills: (refresh = false) => jsonFetch<{ skills: SkillInfo[] }>(`/api/skills${refresh ? '?refresh=true' : ''}`),
  toggleSkill: (id: string, enabled: boolean) =>
    jsonFetch<{ ok: boolean }>(`/api/skills/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  health: () => jsonFetch<{ ok: boolean }>('/api/health'),
  discoverModels: (refresh = false) => jsonFetch<ModelsDiscovery>(refresh ? '/api/models?refresh=true' : '/api/models'),
  loadModel: (model_id: string, lora_path = '') =>
    jsonFetch<{ ok: boolean; error?: string }>('/api/models/load', {
      method: 'POST',
      body: JSON.stringify({ model_id, lora_path }),
    }),
  glimmerStatus: () => jsonFetch<GlimmerStatus>('/api/glimmer/status'),
  glimmerStart: () => jsonFetch<GlimmerStatus>('/api/glimmer/start', { method: 'POST' }),
  glimmerPause: () => jsonFetch<GlimmerStatus>('/api/glimmer/pause', { method: 'POST' }),
  listVoices: () => jsonFetch<{ voices: LocalVoice[] }>('/api/voices'),

  kokoroStatus: () => jsonFetch<{ available: boolean; model_dir: string; voices: number }>('/api/kokoro/status'),
  kokoroBases: () => jsonFetch<{ bases: KokoroBase[] }>('/api/kokoro/bases'),
  async kokoroPreview(mix: Record<string, number>, text: string, speed: number): Promise<ArrayBuffer> {
    const res = await fetch(`${API_BASE}/api/kokoro/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mix, text, speed }),
    });
    if (!res.ok) throw new Error(await errorText(res));
    return res.arrayBuffer();
  },
  async kokoroSave(name: string, mix: Record<string, number>): Promise<{ voice: { name: string; accent: string } }> {
    const res = await fetch(`${API_BASE}/api/kokoro/voices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mix }),
    });
    if (!res.ok) throw new Error(await errorText(res));
    return res.json();
  },
  async kokoroDelete(name: string): Promise<void> {
    const res = await fetch(`${API_BASE}/api/kokoro/voices/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorText(res));
  },

  listPersonas: () => jsonFetch<{ personas: Persona[] }>('/api/personas'),
  savePersona: (persona: Partial<Persona>) =>
    jsonFetch<{ persona: Persona }>('/api/personas', {
      method: 'POST',
      body: JSON.stringify(persona),
    }),
  deletePersona: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/personas/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listMessages: (personaId: string) =>
    jsonFetch<{ messages: ChatMessage[] }>(`/api/messages/${encodeURIComponent(personaId)}`),
  clearMessages: (personaId: string) =>
    jsonFetch<{ ok: boolean }>(`/api/messages/${encodeURIComponent(personaId)}`, {
      method: 'DELETE',
    }),

  listMemories: (personaId = 'muse-default') =>
    jsonFetch<{ memories: MemoryItem[] }>(`/api/memories?persona_id=${encodeURIComponent(personaId)}`),
  addMemory: (layer: string, content: string, pinned = false, personaId = 'muse-default') =>
    jsonFetch<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify({ persona_id: personaId, layer, content, pinned }),
    }),
  reconsolidateMemory: (id: string, content: string, layer?: string) =>
    jsonFetch<{ memory: MemoryItem }>(`/api/memories/${encodeURIComponent(id)}/reconsolidate`, {
      method: 'POST',
      body: JSON.stringify({ content, layer }),
    }),
  dreamConsolidate: (personaId: string) =>
    jsonFetch<{ ok: boolean; summary: string; merged_count: number; consolidated_count: number; faded_count: number }>(
      `/api/memories/dream/${encodeURIComponent(personaId)}`,
      { method: 'POST' }
    ),
  listPeerCard: (personaId: string) =>
    jsonFetch<{ facts: Array<{ id: string; prefix: string; fact: string; source: string }> }>(
      `/api/peercard/${encodeURIComponent(personaId)}`
    ),
  addPeerFact: (personaId: string, prefix: string, fact: string) =>
    jsonFetch<{ fact: { id: string; prefix: string; fact: string; source: string } }>(
      `/api/peercard/${encodeURIComponent(personaId)}`,
      { method: 'POST', body: JSON.stringify({ prefix, fact }) }
    ),
  deletePeerFact: (factId: string) =>
    jsonFetch<{ ok: boolean }>(`/api/peercard/${encodeURIComponent(factId)}`, { method: 'DELETE' }),
  getPerformanceLog: (personaId: string) =>
    jsonFetch<{
      window_days: number;
      tools: Array<{ tool: string; calls: number; success_rate: number; avg_ms: number }>;
      recent_dreams: Array<{ summary: string; created_at: number }>;
    }>(`/api/memory/performance/${encodeURIComponent(personaId)}`),
  toggleMemoryPin: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/memories/${encodeURIComponent(id)}/pin`, { method: 'POST' }),
  deleteMemory: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/memories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listTasks: (personaId?: string) =>
    jsonFetch<{ tasks: AgentTask[] }>(
      personaId ? `/api/tasks?persona_id=${encodeURIComponent(personaId)}` : '/api/tasks'
    ),
  createTask: (persona_id: string, title: string, description: string) =>
    jsonFetch<{ task: AgentTask }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ persona_id, title, description }),
    }),
  approveTask: (id: string, approved: boolean) =>
    jsonFetch<{ task: AgentTask }>(`/api/tasks/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approved }),
    }),
  cancelTask: (id: string) =>
    jsonFetch<{ task: AgentTask }>(`/api/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  deleteTask: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getImageModelStatus: () =>
    jsonFetch<{
      config: { backend: string; forge_url: string; comfy_url: string; model: string; steps: number; width: number; height: number };
      forge_online: boolean;
      comfy_online: boolean;
      ready: boolean;
      models: string[];
    }>('/api/image-model/status'),
  saveImageModelConfig: (cfg: Record<string, any>) =>
    jsonFetch<{ ok: boolean; config: Record<string, any> }>('/api/image-model/config', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),
  generateLocalImage: (persona_id: string, prompt: string) =>
    jsonFetch<{ ok: boolean; path?: string; filename?: string; url?: string; backend?: string; model?: string; error?: string }>(
      '/api/image-model/generate',
      { method: 'POST', body: JSON.stringify({ persona_id, prompt }) }
    ),

  getFeed: (personaId: string) =>
    jsonFetch<{ items: Array<{ id: string; icon: string; title: string; body: string; time: string }> }>(
      `/api/feed/${encodeURIComponent(personaId)}`
    ),
  refreshFeed: (personaId: string) =>
    jsonFetch<{ items: Array<{ id: string; icon: string; title: string; body: string; time: string }> }>(
      `/api/feed/${encodeURIComponent(personaId)}/refresh`,
      { method: 'POST' }
    ),

  getSettings: () => jsonFetch<{ settings: Record<string, any> }>('/api/settings'),
  updateSetting: (key: string, value: any) =>
    jsonFetch<{ settings: Record<string, any> }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify({ key, value }),
    }),

  // Per-companion sandboxed local computer
  computerList: (personaId: string) =>
    jsonFetch<{ root: string; files: Array<{ path: string; name: string; folder: string; size: number }> }>(
      `/api/computer/${encodeURIComponent(personaId)}/files`
    ),
  computerUpload: async (personaId: string, file: File) => {
    const fd = new FormData();
    fd.append('persona_id', personaId);
    fd.append('file', file);
    const res = await fetch(`${API_BASE}/api/computer/upload`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    return res.json() as Promise<{
      ok: boolean;
      path: string;
      filename: string;
      kind: 'document' | 'image' | 'video' | 'blend';
      size: number;
      url: string;
      preview: string;
    }>;
  },
  computerRead: (personaId: string, path: string) =>
    jsonFetch<{ ok: boolean; path: string; content: string; error?: string }>(
      `/api/computer/${encodeURIComponent(personaId)}/file?path=${encodeURIComponent(path)}`
    ),
  computerWrite: (personaId: string, path: string, content: string) =>
    jsonFetch<{ ok: boolean; path: string; size: number }>(
      `/api/computer/${encodeURIComponent(personaId)}/file`,
      { method: 'POST', body: JSON.stringify({ path, content }) }
    ),
  computerDelete: (personaId: string, path: string) =>
    jsonFetch<{ ok: boolean }>(
      `/api/computer/${encodeURIComponent(personaId)}/file?path=${encodeURIComponent(path)}`,
      { method: 'DELETE' }
    ),
  computerExec: (personaId: string, command: string, mode: 'python' | 'shell' = 'python') =>
    jsonFetch<{ ok: boolean; stdout: string; stderr: string; exit_code: number; cwd?: string }>(
      `/api/computer/${encodeURIComponent(personaId)}/exec`,
      { method: 'POST', body: JSON.stringify({ command, mode }) }
    ),
  computerSearch: (query: string) =>
    jsonFetch<{ ok: boolean; query: string; results: Array<{ title: string; url: string; snippet: string }>; error?: string }>(
      '/api/computer/search',
      { method: 'POST', body: JSON.stringify({ query }) }
    ),
  computerBrowse: (url: string) =>
    jsonFetch<{ ok: boolean; url: string; title: string; text: string; error?: string }>(
      '/api/computer/browse',
      { method: 'POST', body: JSON.stringify({ url }) }
    ),

  listDiaries: (personaId: string) =>
    jsonFetch<{ diaries: Array<{ id: string; persona_id: string; title: string; content: string; mood: string; entry_date: string; linked_memories: string[]; updated_at: number }> }>(
      `/api/diaries/${encodeURIComponent(personaId)}`
    ),
  saveDiary: (entry: { id?: string; persona_id: string; title: string; content: string; mood: string; entry_date: string; linked_memories?: string[] }) =>
    jsonFetch<{ diary: any }>('/api/diaries', {
      method: 'POST',
      body: JSON.stringify(entry),
    }),
  reflectDiary: (personaId: string) =>
    jsonFetch<{ diary: any }>(`/api/diaries/reflect/${encodeURIComponent(personaId)}`, { method: 'POST' }),
  deleteDiary: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/diaries/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  generateAvatarFromPrompt: (prompt: string) =>
    jsonFetch<{ ok: boolean; mode: 'sd_local' | 'recipe'; imageDataUrl?: string; patch?: Record<string, any>; note?: string }>(
      '/api/avatar/generate',
      { method: 'POST', body: JSON.stringify({ prompt }) }
    ),

  async synthesizeTTS(text: string, voiceName: string, rate: number, pitch: number): Promise<ArrayBuffer> {
    const res = await fetch(`${API_BASE}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice_name: voiceName, rate, pitch }),
    });
    if (!res.ok) return new ArrayBuffer(0);
    return res.arrayBuffer();
  },

  async transcribeAudio(blob: Blob): Promise<{ text: string; engine: string; hint?: string }> {
    const form = new FormData();
    form.append('file', blob, 'utterance.webm');
    const res = await fetch(`${API_BASE}/api/stt`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) return { text: '', engine: 'error' };
    return res.json();
  },

  async streamChat(
    params: {
      persona_id: string;
      message: string;
      model_id?: string;
      lora_path?: string;
      voice_mode?: boolean;
      temperature?: number;
    },
    handlers: {
      onToken: (token: string) => void;
      onMemories?: (items: MemoryItem[]) => void;
      /** The companion opened a web page while answering (shown in the browser pane). */
      onBrowse?: (url: string) => void;
      /** Live companion computer activity (auto-opens Computer pane and takes browser control). */
      onComputerAction?: (ev: ComputerActionEvent) => void;
      onDone: (msg: ChatMessage, emotion: EmotionState) => void;
    },
    signal?: AbortSignal
  ): Promise<void> {
    const res = await fetch(`${API_BASE}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Chat stream failed (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const ev = JSON.parse(raw);
          if (ev.type === 'token') handlers.onToken(ev.content);
          else if (ev.type === 'memories' && handlers.onMemories) handlers.onMemories(ev.items);
          else if (ev.type === 'browse' && handlers.onBrowse && typeof ev.url === 'string') handlers.onBrowse(ev.url);
          else if (ev.type === 'computer_action' && handlers.onComputerAction) handlers.onComputerAction({ ...ev, ts: Date.now() });
          else if (ev.type === 'done') handlers.onDone(ev.message, ev.emotion);
        } catch {
          // ignore malformed partial line
        }
      }
    }
  },
};
