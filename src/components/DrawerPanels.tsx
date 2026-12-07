import { CatPicker } from './CatPicker';
import { catSrc, freshCat } from '../cats';
import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { VoiceMixer } from './VoiceMixer';
import { LmStudioCard } from './LmStudioCard';
import { ModelDownloader } from './ModelDownloader';
import {
  Brain,
  Check,
  Cpu,
  FolderPlus,
  ListChecks,
  Pin,
  Plus,
  RefreshCw,
  Shuffle,
  ShieldAlert,
  Trash2,
  UserCircle2,
  Volume2,
  X,
} from 'lucide-react';
import {
  AgentTask,
  LocalVoice,
  MemoryItem,
  ModelsDiscovery,
  Persona,
} from '../types';

interface ModelsDrawerProps {
  discovery: ModelsDiscovery | null;
  activeModelId: string;
  activeLoraPath: string;
  modelFolders: string[];
  onRefresh: () => void;
  onSelectModel: (modelId: string) => void;
  onSelectLora: (loraPath: string) => void;
  onAddFolder: (folder: string) => void;
  onAddEndpoint: (name: string, url: string, type: 'ollama' | 'openai' | 'hf_space') => void;
  onClose: () => void;
}

export const ModelsDrawer: React.FC<ModelsDrawerProps> = ({
  discovery,
  activeModelId,
  activeLoraPath,
  modelFolders,
  onRefresh,
  onSelectModel,
  onSelectLora,
  onAddFolder,
  onAddEndpoint,
  onClose,
}) => {
  const [newFolder, setNewFolder] = useState('');
  const [epName, setEpName] = useState('');
  const [epUrl, setEpUrl] = useState('http://127.0.0.1:1234');
  const [epType, setEpType] = useState<'ollama' | 'openai' | 'hf_space'>('openai');
  const [imgSlot, setImgSlot] = useState<{
    backend: string;
    forge_url: string;
    comfy_url: string;
    model: string;
    steps: number;
  }>({
    backend: 'auto',
    forge_url: 'http://127.0.0.1:7860',
    comfy_url: 'http://127.0.0.1:8188',
    model: 'flux1-schnell-bnb-nf4.safetensors',
    steps: 6,
  });
  const [imgOnline, setImgOnline] = useState<{ forge: boolean; comfy: boolean; models: string[] }>({
    forge: false,
    comfy: false,
    models: [],
  });
  const [imgSaved, setImgSaved] = useState('');

  useEffect(() => {
    api
      .getImageModelStatus()
      .then((res) => {
        if (res.config) setImgSlot(res.config);
        setImgOnline({ forge: res.forge_online, comfy: res.comfy_online, models: res.models || [] });
      })
      .catch(() => {});
  }, []);
  const [hfSpaceUrl, setHfSpaceUrl] = useState('');

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <Cpu size={16} />
          <span>Local Models & LoRAs</span>
        </div>
        <div className="row-gap">
          <button className="icon-btn" onClick={onRefresh} title="Rescan local models">
            <RefreshCw size={15} />
          </button>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="drawer-body">
        <ModelDownloader onModelsChanged={onRefresh} />
        <LmStudioCard onModelsChanged={onRefresh} />

        <label className="field-label">Detected Local Engines</label>
        <div className="engine-grid">
          {(discovery?.engines || []).map((eng) => (
            <div key={eng.url} className={`engine-pill ${eng.online ? 'engine-pill--on' : ''}`}>
              <span className={`dot ${eng.online ? 'dot--green' : 'dot--muted'}`} />
              <span>{eng.name}</span>
              <span className="muted-sm">{eng.online ? `${eng.count}` : 'offline'}</span>
            </div>
          ))}
        </div>

        <label className="field-label">Installed Local Models</label>
        <div className="list-stack">
          {(discovery?.models || []).map((m) => {
            const selected = (activeModelId || 'builtin::muse-offline-lite') === m.id;
            return (
              <button
                key={m.id}
                className={`item-row ${selected ? 'item-row--active' : ''}`}
                onClick={() => onSelectModel(m.id)}
              >
                <div className="item-main">
                  <div className="item-title">{m.name}</div>
                  <div className="item-sub">
                    {m.providerLabel} · {m.sizeLabel}
                  </div>
                </div>
                {selected && <Check size={16} className="accent-icon" />}
              </button>
            );
          })}
        </div>

        <label className="field-label">Local LoRA Adapters (PEFT / Unsloth)</label>
        <div className="list-stack">
          <button
            className={`item-row ${!activeLoraPath ? 'item-row--active' : ''}`}
            onClick={() => onSelectLora('')}
          >
            <div className="item-main">
              <div className="item-title">None (Base Model Only)</div>
            </div>
            {!activeLoraPath && <Check size={16} className="accent-icon" />}
          </button>
          {(discovery?.loras || []).map((l) => (
            <button
              key={l.path}
              className={`item-row ${activeLoraPath === l.path ? 'item-row--active' : ''}`}
              onClick={() => onSelectLora(l.path)}
            >
              <div className="item-main">
                <div className="item-title">{l.name}</div>
                <div className="item-sub">{l.path}</div>
              </div>
              {activeLoraPath === l.path && <Check size={16} className="accent-icon" />}
            </button>
          ))}
        </div>

        <label className="field-label">Scan Folder for .gguf / .safetensors / LoRAs</label>
        <div className="input-row">
          <input
            className="text-input"
            placeholder="C:\Users\...\Models"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
          />
          <button
            className="secondary-btn"
            onClick={async () => {
              if (window.museDesktop?.pickModelFolder) {
                const picked = await window.museDesktop.pickModelFolder();
                if (picked) onAddFolder(picked);
                return;
              }
              if (!newFolder.trim()) return;
              onAddFolder(newFolder.trim());
              setNewFolder('');
            }}
          >
            <FolderPlus size={14} /> Browse
          </button>
          {newFolder.trim() && (
            <button
              className="secondary-btn"
              onClick={() => {
                onAddFolder(newFolder.trim());
                setNewFolder('');
              }}
            >
              Add
            </button>
          )}
        </div>
        <div className="folder-tags">
          {modelFolders.map((f) => (
            <span key={f} className="tiny-tag" title={f}>
              {f}
            </span>
          ))}
        </div>

        <label className="field-label">Connect HuggingFace Space</label>
        <div className="input-row">
          <input
            className="text-input"
            placeholder="https://owner-space.hf.space or huggingface.co/spaces/..."
            value={hfSpaceUrl}
            onChange={(e) => setHfSpaceUrl(e.target.value)}
          />
          <button
            className="secondary-btn"
            onClick={() => {
              if (!hfSpaceUrl.trim()) return;
              const clean = hfSpaceUrl.trim();
              const label = clean.replace(/^https?:\/\//, '').split(/[/.]/)[0] || 'HF Space';
              onAddEndpoint(label, clean, 'hf_space');
              setHfSpaceUrl('');
            }}
          >
            <Plus size={14} /> Connect
          </button>
        </div>

        <label className="field-label">Connect LM Studio / Local Server</label>
        <div className="input-col">
          <input
            className="text-input"
            placeholder="Label (e.g. LM Studio, Ollama, Jan)"
            value={epName}
            onChange={(e) => setEpName(e.target.value)}
          />
          <div className="input-row">
            <input
              className="text-input"
              placeholder="http://127.0.0.1:1234"
              value={epUrl}
              onChange={(e) => setEpUrl(e.target.value)}
            />
            <select
              className="select-input"
              value={epType}
              onChange={(e) => setEpType(e.target.value as 'ollama' | 'openai' | 'hf_space')}
            >
              <option value="openai">LM Studio / OpenAI</option>
              <option value="ollama">Ollama</option>
              <option value="hf_space">HF Space</option>
            </select>
            <button
              className="secondary-btn"
              onClick={() => {
                if (!epUrl.trim()) return;
                onAddEndpoint(epName.trim() || 'LM Studio', epUrl.trim(), epType);
                setEpName('');
              }}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <label className="field-label" style={{ marginTop: 14 }}>
          Local Image Model Slot (Flux / Forge / ComfyUI)
        </label>
        <div className="drawer-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="muted-note">
            Forge/A1111 ({imgOnline.forge ? 'Online' : 'Offline'}) · ComfyUI ({imgOnline.comfy ? 'Online' : 'Offline'}) — companions use this slot automatically for{' '}
            <code>[[GENERATE_IMAGE: ...]]</code>.
          </div>
          <div className="input-row">
            <select
              className="select-input"
              value={imgSlot.backend}
              onChange={(e) => setImgSlot((s) => ({ ...s, backend: e.target.value }))}
            >
              <option value="auto">Auto (Forge → ComfyUI)</option>
              <option value="forge">Forge / A1111 (7860)</option>
              <option value="comfyui">ComfyUI (8188)</option>
            </select>
            <input
              className="text-input"
              placeholder="flux1-schnell-bnb-nf4.safetensors"
              value={imgSlot.model}
              onChange={(e) => setImgSlot((s) => ({ ...s, model: e.target.value }))}
              list="flux-models-list"
            />
            <datalist id="flux-models-list">
              {imgOnline.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
          <div className="input-row">
            <input
              className="text-input"
              placeholder="Forge URL (http://127.0.0.1:7860)"
              value={imgSlot.forge_url}
              onChange={(e) => setImgSlot((s) => ({ ...s, forge_url: e.target.value }))}
            />
            <input
              className="text-input"
              placeholder="ComfyUI URL (http://127.0.0.1:8188)"
              value={imgSlot.comfy_url}
              onChange={(e) => setImgSlot((s) => ({ ...s, comfy_url: e.target.value }))}
            />
            <button
              className="secondary-btn"
              onClick={async () => {
                await api.saveImageModelConfig(imgSlot);
                setImgSaved('Saved!');
                setTimeout(() => setImgSaved(''), 2000);
              }}
            >
              {imgSaved || 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface MemoryDrawerProps {
  memories: MemoryItem[];
  onAdd: (category: string, content: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const MemoryDrawer: React.FC<MemoryDrawerProps> = ({
  memories,
  onAdd,
  onTogglePin,
  onDelete,
  onClose,
}) => {
  const [cat, setCat] = useState('preference');
  const [text, setText] = useState('');

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <Brain size={16} />
          <span>Local Memory Vault</span>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="drawer-body">
        <p className="hint-text">
          Stored 100% locally in SQLite and injected into your local model context so your companion remembers your goals, routines, and preferences.
        </p>
        <div className="input-col">
          <div className="input-row">
            <select className="select-input" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="profile">Profile</option>
              <option value="preference">Preference</option>
              <option value="goal">Goal</option>
              <option value="routine">Routine</option>
              <option value="note">Note</option>
            </select>
            <input
              className="text-input"
              placeholder="Add a memory..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && text.trim()) {
                  onAdd(cat, text.trim());
                  setText('');
                }
              }}
            />
            <button
              className="secondary-btn"
              onClick={() => {
                if (!text.trim()) return;
                onAdd(cat, text.trim());
                setText('');
              }}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div className="list-stack">
          {memories.length === 0 && <div className="empty-state">No memories saved yet. Chat naturally or add one above.</div>}
          {memories.map((m) => (
            <div key={m.id} className="memory-card">
              <div className="memory-meta">
                <span className="tiny-tag">{m.category}</span>
                <div className="row-gap">
                  <button
                    className={`icon-btn ${m.pinned ? 'icon-btn--accent' : ''}`}
                    onClick={() => onTogglePin(m.id)}
                    title="Pin memory"
                  >
                    <Pin size={13} />
                  </button>
                  <button
                    className="icon-btn"
                    onClick={() => {
                      if (window.confirm("Delete this memory? This can't be undone.")) onDelete(m.id);
                    }}
                    title="Delete memory"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              <div className="memory-text">{m.content}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface TasksDrawerProps {
  tasks: AgentTask[];
  onCreate: (title: string, description: string) => void;
  onApprove: (id: string, approved: boolean) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const TasksDrawer: React.FC<TasksDrawerProps> = ({
  tasks,
  onCreate,
  onApprove,
  onDelete,
  onClose,
}) => {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <ListChecks size={16} />
          <span>Tasks & Approvals</span>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="drawer-body">
        <div className="input-col">
          <input
            className="text-input"
            placeholder="Delegate a task (e.g. Plan my weekend trip)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="textarea-input"
            rows={2}
            placeholder="Optional details or goals..."
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          <button
            className="primary-btn"
            onClick={() => {
              if (!title.trim()) return;
              onCreate(title.trim(), desc.trim());
              setTitle('');
              setDesc('');
            }}
          >
            Run Background Task
          </button>
        </div>

        <div className="list-stack">
          {tasks.length === 0 && (
            <div className="empty-state">
              No active background tasks. Delegate one above and your companion will prepare a plan and ask your approval before saving locally.
            </div>
          )}
          {tasks.map((t) => (
            <div key={t.id} className="task-card">
              <div className="task-head">
                <div>
                  <div className="item-title">{t.title}</div>
                  <div className="item-sub">Status: {t.status.replace('_', ' ')}</div>
                </div>
                <button className="icon-btn" onClick={() => onDelete(t.id)} title="Delete task">
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="task-steps">
                {t.steps.map((s, idx) => (
                  <div key={idx} className={`step-row step-row--${s.status}`}>
                    <span className="step-bullet" />
                    <span>{s.title}</span>
                  </div>
                ))}
              </div>
              {t.approval_required && t.approval_status === 'pending' && (
                <div className="approval-box">
                  <div className="approval-title">
                    <ShieldAlert size={14} /> Approval Required
                  </div>
                  <div className="item-sub">
                    Save generated plan to local workspace ({t.approval_payload?.filename})?
                  </div>
                  <div className="row-gap">
                    <button className="approve-btn" onClick={() => onApprove(t.id, true)}>
                      Approve & Save
                    </button>
                    <button className="deny-btn" onClick={() => onApprove(t.id, false)}>
                      Deny
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface PersonaDrawerProps {
  personas: Persona[];
  activePersona: Persona;
  voices: LocalVoice[];
  onSelect: (id: string) => void;
  onSave: (persona: Partial<Persona>) => void;
  onDelete: (id: string) => void;
  onTestVoice: (voiceName: string, rate: number, pitch: number) => void;
  onVoicesChanged: () => Promise<void> | void;
  onClose: () => void;
}

export const PersonaDrawer: React.FC<PersonaDrawerProps> = ({
  personas,
  activePersona,
  voices,
  onSelect,
  onSave,
  onDelete,
  onTestVoice,
  onVoicesChanged,
  onClose,
}) => {
  const [draft, setDraft] = useState<Persona>(activePersona);
  const [mixerOpen, setMixerOpen] = useState(false);
  const kokoro = voices.filter((v) => v.engine === 'kokoro');
  const windows = voices.filter((v) => v.engine !== 'kokoro');
  const kokoroByAccent: Record<string, LocalVoice[]> = {};
  for (const v of kokoro) (kokoroByAccent[v.accent || 'Other'] = kokoroByAccent[v.accent || 'Other'] || []).push(v);

  React.useEffect(() => {
    setDraft(activePersona);
  }, [activePersona.id]);

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <UserCircle2 size={16} />
          <span>Personas & Local Voice</span>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="drawer-body">
        <label className="field-label">Cat Catalog ({personas.length} companions — unlimited)</label>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))',
            gap: 8,
            maxHeight: 190,
            overflowY: 'auto',
            padding: 4,
            borderRadius: 10,
            background: 'var(--surface, rgba(255,255,255,0.03))',
            border: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          {personas.map((p) => {
            const pSrc =
              p.avatar?.archetype === 'custom_image' && p.avatar?.customIdleImage
                ? p.avatar.customIdleImage
                : catSrc(p.avatar?.catVariant || 'calico');
            const isSel = p.id === activePersona.id;
            return (
              <button
                key={p.id}
                onClick={() => onSelect(p.id)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  padding: '8px 6px',
                  borderRadius: 10,
                  border: isSel ? '2px solid var(--accent-solid, #c86446)' : '1px solid var(--border)',
                  background: isSel ? 'var(--surface-2, rgba(200,100,70,0.12))' : 'transparent',
                  color: 'var(--text)',
                  cursor: 'pointer',
                }}
              >
                <img
                  src={pSrc}
                  alt={p.name}
                  style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', display: 'block' }}
                />
                <span style={{ fontSize: 11.5, fontWeight: 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.name}
                </span>
              </button>
            );
          })}
          <button
            onClick={() =>
              onSave({
                name: `Companion ${personas.length + 1}`,
                tagline: 'Custom local persona',
                system_prompt: 'You are a warm, helpful local AI companion.',
                tone: 'warm',
                avatar: { ...activePersona.avatar, archetype: 'muse_mascot', catVariant: freshCat(personas.map((p) => p.avatar?.catVariant || '')) },
              })
            }
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '8px 6px',
              borderRadius: 10,
              border: '1px dashed var(--border-strong, var(--border))',
              background: 'transparent',
              color: 'var(--muted)',
              cursor: 'pointer',
              minHeight: 78,
            }}
          >
            <Plus size={18} />
            <span style={{ fontSize: 11, fontWeight: 600 }}>New Cat</span>
          </button>
        </div>

        {/* Close-up preview of the selected cat while creating/editing */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: 12,
            borderRadius: 14,
            background: 'var(--surface, rgba(255,255,255,0.03))',
            border: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: 96,
              height: 96,
              borderRadius: '50%',
              overflow: 'hidden',
              border: '3px solid var(--accent-solid, #c86446)',
              flexShrink: 0,
              background: '#a85b3f',
            }}
          >
            <img
              src={
                draft.avatar?.archetype === 'custom_image' && draft.avatar?.customIdleImage
                  ? draft.avatar.customIdleImage
                  : catSrc(draft.avatar?.catVariant || 'calico')
              }
              alt={draft.name}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{draft.name || 'New Companion'}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              Cat: {draft.avatar?.catVariant || 'calico'} · Tone: {draft.tone}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
              Pick any cat below to preview up close — your app icon updates automatically when saved.
            </div>
          </div>
        </div>

        <label className="field-label">Name</label>
        <input
          className="text-input"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />

        <label className="field-label">Cat</label>
        <CatPicker
          value={draft.avatar?.catVariant || 'calico'}
          onChange={(c) => setDraft({ ...draft, avatar: { ...draft.avatar, archetype: 'muse_mascot', catVariant: c } })}
        />

        <label className="field-label">Personality Tone (Switchable Mid-Call)</label>
        <div className="chip-grid">
          {['warm', 'playful', 'calm', 'professional', 'direct'].map((t) => (
            <button
              key={t}
              className={`chip-btn ${draft.tone === t ? 'chip-btn--active' : ''}`}
              onClick={() => setDraft({ ...draft, tone: t })}
            >
              {t}
            </button>
          ))}
        </div>

        <label className="field-label">System Prompt</label>
        <textarea
          className="textarea-input"
          rows={4}
          value={draft.system_prompt}
          onChange={(e) => setDraft({ ...draft, system_prompt: e.target.value })}
        />

        <label className="field-label">
          Local Offline Voice{kokoro.length ? ` (${kokoro.length} Kokoro + Windows)` : ' (Windows SAPI5)'}
        </label>
        <div className="input-row">
          <select
            className="select-input flex-1"
            value={draft.voice_name}
            onChange={(e) => setDraft({ ...draft, voice_name: e.target.value })}
          >
            <option value="">System Default Voice</option>
            {Object.entries(kokoroByAccent)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([accent, list]) => (
                <optgroup key={accent} label={`Kokoro: ${accent}`}>
                  {list.map((v) => (
                    <option key={v.name} value={v.name} title={v.description}>
                      {v.name.replace('kokoro:', '')}
                    </option>
                  ))}
                </optgroup>
              ))}
            {windows.length > 0 && (
              <optgroup label="Windows voices">
                {windows.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.gender})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            className="secondary-btn"
            onClick={() => onTestVoice(draft.voice_name, draft.voice_rate, draft.voice_pitch)}
            title="Test local voice"
          >
            <Volume2 size={14} /> Test
          </button>
        </div>
        {draft.voice_name.startsWith('kokoro:') && (
          <p className="hint-text">{voices.find((v) => v.name === draft.voice_name)?.description}</p>
        )}
        {mixerOpen ? (
          <VoiceMixer
            voices={voices}
            onSaved={async (voiceName) => {
              await onVoicesChanged();
              setDraft((d) => ({ ...d, voice_name: voiceName }));
            }}
            onClose={() => setMixerOpen(false)}
          />
        ) : (
          <button className="secondary-btn" onClick={() => setMixerOpen(true)}>
            <Shuffle size={14} /> Mix a new voice
          </button>
        )}

        <label className="field-label">Speed ({draft.voice_rate.toFixed(2)}x)</label>
        <input
          type="range"
          min={0.6}
          max={1.6}
          step={0.05}
          value={draft.voice_rate}
          onChange={(e) => setDraft({ ...draft, voice_rate: parseFloat(e.target.value) })}
          className="range-input"
        />

        <label className="field-label">Pitch ({draft.voice_pitch.toFixed(2)}x)</label>
        <input
          type="range"
          min={0.7}
          max={1.4}
          step={0.05}
          value={draft.voice_pitch}
          onChange={(e) => setDraft({ ...draft, voice_pitch: parseFloat(e.target.value) })}
          className="range-input"
        />

        <div className="row-gap">
          <button className="primary-btn flex-1" onClick={() => onSave(draft)}>
            Save Persona
          </button>
          {personas.length > 1 && (
            <button
              className="deny-btn"
              onClick={() => {
                if (
                  window.confirm(
                    `Delete ${draft.name || 'this companion'}? Their memories, diary and chats are deleted for good. This can't be undone.`
                  )
                ) {
                  onDelete(draft.id);
                }
              }}
              title="Delete persona"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
