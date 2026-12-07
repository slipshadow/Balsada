import React, { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Check,
  History,
  IdCard,
  MoonStar,
  Pencil,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { MemoryItem } from '../types';

interface CognitiveMemoryPanelProps {
  personaId: string;
  personaName: string;
  memories: MemoryItem[];
  onAdd: (layer: string, content: string) => void;
  onReconsolidate: (id: string, content: string) => void;
  onDream: () => Promise<string>;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const LAYERS = ['all', 'episodic', 'semantic', 'procedural', 'prospective', 'schema', 'faded'] as const;
const PEER_PREFIXES = ['NAME', 'TIMEZONE', 'PREFERENCE', 'INSTRUCTION', 'TRAIT', 'INTEREST', 'ROLE', 'PROJECT'];

export const CognitiveMemoryPanel: React.FC<CognitiveMemoryPanelProps> = ({
  personaId,
  personaName,
  memories,
  onAdd,
  onReconsolidate,
  onDream,
  onTogglePin,
  onDelete,
  onClose,
}) => {
  const [section, setSection] = useState<'memories' | 'peercard' | 'loop'>('memories');
  const [filter, setFilter] = useState<(typeof LAYERS)[number]>('all');
  const [newLayer, setNewLayer] = useState<'episodic' | 'semantic' | 'procedural' | 'prospective' | 'schema'>('semantic');
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string>('');
  const [editDraft, setEditDraft] = useState('');
  const [dreaming, setDreaming] = useState(false);
  const [dreamSummary, setDreamSummary] = useState('');

  // Layer 5: Biographical Peer Card
  const [peerFacts, setPeerFacts] = useState<Array<{ id: string; prefix: string; fact: string; source: string }>>([]);
  const [peerPrefix, setPeerPrefix] = useState('PREFERENCE');
  const [peerText, setPeerText] = useState('');

  // Self-Improvement Loop: 7-day Performance Log
  const [perfLog, setPerfLog] = useState<{
    tools: Array<{ tool: string; calls: number; success_rate: number; avg_ms: number }>;
    recent_dreams: Array<{ summary: string; created_at: number }>;
  }>({ tools: [], recent_dreams: [] });

  const refreshExtras = async () => {
    try {
      const [pc, pl] = await Promise.all([api.listPeerCard(personaId), api.getPerformanceLog(personaId)]);
      setPeerFacts(pc.facts);
      setPerfLog(pl);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshExtras();
  }, [personaId]);

  const activeMemories = memories.filter((m) => (m.status || 'active') === 'active');
  const avgStrength = activeMemories.length
    ? Math.round(
        (activeMemories.reduce((acc, m) => acc + (m.effective_strength ?? m.strength ?? 0.75), 0) /
          activeMemories.length) *
          100
      )
    : 100;

  const visible = memories.filter((m) => {
    const st = m.status || 'active';
    if (filter === 'faded') return st !== 'active';
    if (st !== 'active') return false;
    if (filter === 'all') return true;
    return (m.layer || m.category || 'episodic') === filter;
  });

  const handleDream = async () => {
    setDreaming(true);
    try {
      const msg = await onDream();
      setDreamSummary(msg);
      await refreshExtras();
    } finally {
      setDreaming(false);
    }
  };

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <Brain size={16} />
          <span>{personaName}&apos;s Memory Architecture</span>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close">
          <X size={16} />
        </button>
      </div>

      <div className="drawer-body">
        {/* Top Mode Tabs: Cognitive Layers · Peer Card · Self-Improvement Loop */}
        <div className="chip-grid">
          <button
            className={`chip-btn ${section === 'memories' ? 'chip-btn--active' : ''}`}
            onClick={() => setSection('memories')}
          >
            <Brain size={12} /> Layers ({activeMemories.length})
          </button>
          <button
            className={`chip-btn ${section === 'peercard' ? 'chip-btn--active' : ''}`}
            onClick={() => setSection('peercard')}
          >
            <IdCard size={12} /> Peer Card ({peerFacts.length})
          </button>
          <button
            className={`chip-btn ${section === 'loop' ? 'chip-btn--active' : ''}`}
            onClick={() => setSection('loop')}
          >
            <Activity size={12} /> Self-Improve
          </button>
        </div>

        {/* Cognitive Stats + Nightly Dream Consolidation */}
        <div className="cog-stats-bar">
          <div className="cog-stat">
            <span className="cog-stat-val">{activeMemories.length}</span>
            <span className="cog-stat-lbl">Active</span>
          </div>
          <div className="cog-stat">
            <span className="cog-stat-val">{avgStrength}%</span>
            <span className="cog-stat-lbl">Strength</span>
          </div>
          <button className="dream-btn" onClick={handleDream} disabled={dreaming}>
            <MoonStar size={14} />
            <span>{dreaming ? 'Dreaming...' : 'Run Dream'}</span>
          </button>
        </div>

        {dreamSummary && <div className="dream-banner">{dreamSummary}</div>}

        {/* TAB 1: COGNITIVE MEMORY LAYERS */}
        {section === 'memories' && (
          <>
            <div className="chip-grid">
              {LAYERS.map((l) => (
                <button
                  key={l}
                  className={`chip-btn ${filter === l ? 'chip-btn--active' : ''}`}
                  onClick={() => setFilter(l)}
                >
                  {l}
                </button>
              ))}
            </div>

            <div className="input-row">
              <select
                className="select-input"
                value={newLayer}
                onChange={(e) => setNewLayer(e.target.value as any)}
              >
                <option value="semantic">Semantic</option>
                <option value="episodic">Episodic</option>
                <option value="procedural">Procedural</option>
                <option value="prospective">Prospective</option>
                <option value="schema">Schema</option>
              </select>
              <input
                className="text-input"
                placeholder="Encode memory (auto-reinforces duplicates)..."
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && text.trim()) {
                    onAdd(newLayer, text.trim());
                    setText('');
                  }
                }}
              />
              <button
                className="secondary-btn"
                onClick={() => {
                  if (!text.trim()) return;
                  onAdd(newLayer, text.trim());
                  setText('');
                }}
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="list-stack">
              {visible.length === 0 && (
                <div className="empty-state">
                  No memories in this layer yet. Chat naturally, write in Diaries, or encode one above.
                </div>
              )}

              {visible.map((m) => {
                const effPct = Math.round((m.effective_strength ?? m.strength ?? 0.75) * 100);
                const layer = m.layer || m.category || 'episodic';
                const hist = m.version_history || [];
                const isEditing = editingId === m.id;

                return (
                  <div key={m.id} className="memory-card">
                    <div className="memory-meta">
                      <div className="row-gap">
                        <span className={`layer-tag layer-tag--${layer}`}>{layer}</span>
                        <span className="muted-sm">
                          {effPct}% · recalled {m.recall_count || 0}×
                        </span>
                      </div>
                      <div className="row-gap">
                        <button
                          className="icon-btn"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditDraft(m.content);
                          }}
                          title="Reconsolidate (edit with history)"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          className={`icon-btn ${m.pinned ? 'icon-btn--accent' : ''}`}
                          onClick={() => onTogglePin(m.id)}
                          title="Pin (prevents decay)"
                        >
                          <Pin size={12} />
                        </button>
                        <button
                          className="icon-btn"
                          onClick={() => {
                            if (window.confirm("Delete this memory? This can't be undone.")) onDelete(m.id);
                          }}
                          title="Forget"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div className="strength-track">
                      <div className="strength-fill" style={{ width: `${effPct}%` }} />
                    </div>

                    {isEditing ? (
                      <div className="input-col">
                        <textarea
                          className="textarea-input"
                          rows={2}
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                        />
                        <div className="row-gap">
                          <button
                            className="primary-btn"
                            style={{ padding: '5px 12px', fontSize: 11.5 }}
                            onClick={() => {
                              if (editDraft.trim()) onReconsolidate(m.id, editDraft.trim());
                              setEditingId('');
                            }}
                          >
                            <Check size={12} /> Reconsolidate
                          </button>
                          <button
                            className="secondary-btn"
                            style={{ padding: '5px 12px', fontSize: 11.5 }}
                            onClick={() => setEditingId('')}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="memory-text">{m.content}</div>
                    )}

                    {hist.length > 0 && (
                      <div className="recon-history">
                        <History size={11} />
                        <span>
                          Reconsolidated {hist.length}× · Previously: &ldquo;{hist[hist.length - 1].previous}&rdquo;
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* TAB 2: LAYER 5 BIOGRAPHICAL PEER CARD (Always injected — no search needed!) */}
        {section === 'peercard' && (
          <>
            <p className="hint-text">
              Stable biographical facts (up to 40) always injected into {personaName}&apos;s context — auto-induced during Dreaming or edited directly below.
            </p>
            <div className="input-row">
              <select
                className="select-input"
                value={peerPrefix}
                onChange={(e) => setPeerPrefix(e.target.value)}
              >
                {PEER_PREFIXES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                className="text-input"
                placeholder="e.g. Direct answers without fluff"
                value={peerText}
                onChange={(e) => setPeerText(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && peerText.trim()) {
                    await api.addPeerFact(personaId, peerPrefix, peerText.trim());
                    setPeerText('');
                    refreshExtras();
                  }
                }}
              />
              <button
                className="secondary-btn"
                onClick={async () => {
                  if (!peerText.trim()) return;
                  await api.addPeerFact(personaId, peerPrefix, peerText.trim());
                  setPeerText('');
                  refreshExtras();
                }}
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="list-stack">
              {peerFacts.length === 0 && (
                <div className="empty-state">
                  No Peer Card facts yet. Add your Name, Timezone, Preferences, or click Run Dream to auto-induce them.
                </div>
              )}
              {peerFacts.map((f) => (
                <div key={f.id} className="memory-card">
                  <div className="memory-meta">
                    <span className="layer-tag layer-tag--semantic">{f.prefix}</span>
                    <button
                      className="icon-btn"
                      onClick={async () => {
                        await api.deletePeerFact(f.id);
                        refreshExtras();
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="memory-text">{f.fact}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* TAB 3: SELF-IMPROVEMENT LOOP (7-day Tool Telemetry + Recent Dreams) */}
        {section === 'loop' && (
          <>
            <p className="hint-text">
              Closed feedback loop: every tool call is timed & tracked, feeding a rolling 7-day Performance Log back into {personaName}&apos;s planning context.
            </p>
            <label className="field-label">7-Day Tool Call Instrumentation</label>
            <div className="list-stack">
              {perfLog.tools.length === 0 && (
                <div className="empty-state">
                  No tool calls recorded yet. Ask {personaName} to search the web, write a file, or run Python!
                </div>
              )}
              {perfLog.tools.map((t) => (
                <div key={t.tool} className="memory-card">
                  <div className="memory-meta">
                    <span className="item-title">{t.tool}</span>
                    <span className="muted-sm">
                      {t.calls} calls · {t.success_rate}% ok · {t.avg_ms}ms
                    </span>
                  </div>
                  <div className="strength-track">
                    <div className="strength-fill" style={{ width: `${t.success_rate}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <label className="field-label">Recent Dream Consolidation Logs</label>
            <div className="list-stack">
              {perfLog.recent_dreams.length === 0 && (
                <div className="empty-state">Click Run Dream above to run consolidation & induction specialists.</div>
              )}
              {perfLog.recent_dreams.map((d, i) => (
                <div key={i} className="memory-card">
                  <div className="memory-text">{d.summary}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
