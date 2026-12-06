import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Brain, Calendar, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { MemoryItem } from '../types';

export interface DiaryEntry {
  id: string;
  persona_id: string;
  title: string;
  content: string;
  mood: string;
  entry_date: string;
  linked_memories: string[];
  updated_at: number;
}

interface DiaryPanelProps {
  personaId: string;
  personaName: string;
  memories: MemoryItem[];
  onPromoteToMemory: (text: string) => void;
  onAskCompanionToWrite: () => void;
}

const MOODS = ['reflective', 'quiet', 'curious', 'warm', 'excited', 'focused'];

/** "2026-01-26" -> "Jan" and "26" for the date block on each entry. */
function monthOf(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short' });
}
function dayOf(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : String(d.getDate());
}

export const DiaryPanel: React.FC<DiaryPanelProps> = ({
  personaId,
  personaName,
  memories,
  onPromoteToMemory,
  onAskCompanionToWrite,
}) => {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mood, setMood] = useState('reflective');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savedNotice, setSavedNotice] = useState('');
  const [reflecting, setReflecting] = useState(false);

  // The companion writes today's entry with its own local model; the new entry opens when it's done.
  const handleReflect = async () => {
    if (reflecting) return;
    setReflecting(true);
    setSavedNotice(`${personaName} is writing today's entry...`);
    try {
      const res = await api.reflectDiary(personaId);
      const d = res.diary;
      setActiveId(d.id);
      setTitle(d.title);
      setContent(d.content);
      setMood(d.mood);
      setEntryDate(d.entry_date);
      setSavedNotice(`${personaName} saved today's entry`);
      const list = await api.listDiaries(personaId);
      setEntries(list.diaries);
    } catch {
      setSavedNotice(`${personaName} couldn't write right now. Is the local model running?`);
    } finally {
      setReflecting(false);
      setTimeout(() => setSavedNotice(''), 3500);
    }
  };

  const loadEntries = useCallback(async () => {
    try {
      const res = await api.listDiaries(personaId);
      setEntries(res.diaries);
      if (res.diaries.length > 0 && !activeId) {
        const first = res.diaries[0];
        setActiveId(first.id);
        setTitle(first.title);
        setContent(first.content);
        setMood(first.mood);
        setEntryDate(first.entry_date);
      }
    } catch {
      // ignore
    }
  }, [personaId, activeId]);

  useEffect(() => {
    setActiveId('');
    loadEntries();
  }, [personaId]);

  const selectEntry = (e: DiaryEntry) => {
    setActiveId(e.id);
    setTitle(e.title);
    setContent(e.content);
    setMood(e.mood);
    setEntryDate(e.entry_date);
  };

  const startNew = () => {
    setActiveId('');
    setTitle(`Field reflection — ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`);
    setContent('');
    setMood('reflective');
    setEntryDate(new Date().toISOString().slice(0, 10));
  };

  const handleSave = async () => {
    if (!title.trim() && !content.trim()) return;
    const res = await api.saveDiary({
      id: activeId || undefined,
      persona_id: personaId,
      title: title.trim() || 'Untitled Entry',
      content,
      mood,
      entry_date: entryDate,
      linked_memories: memories.slice(0, 3).map((m) => m.id),
    });
    setActiveId(res.diary.id);
    setSavedNotice('Saved to Diary & Computer Notes');
    setTimeout(() => setSavedNotice(''), 2500);
    await loadEntries();
  };

  const handleDelete = async (id: string) => {
    await api.deleteDiary(id);
    if (activeId === id) startNew();
    await loadEntries();
  };

  return (
    <div className="diary-shell">
      {/* Left Timeline Column */}
      <aside className="diary-timeline">
        <div className="diary-timeline-head">
          <div className="row-gap">
            <BookOpen size={16} />
            <span>{personaName}&apos;s Diary</span>
          </div>
          <button className="icon-btn" onClick={startNew} title="New diary entry">
            <Plus size={16} />
          </button>
        </div>

        <button className="diary-ai-btn" onClick={handleReflect} disabled={reflecting}>
          <Sparkles size={14} />
          <span>{reflecting ? `${personaName} is writing...` : `Let ${personaName} reflect on today`}</span>
        </button>

        <div className="diary-entry-list">
          {entries.length === 0 && (
            <div className="diary-empty-rail">
              No diary entries yet. Start a quiet reflection or ask {personaName} to write today&apos;s entry.
            </div>
          )}
          {entries.map((e) => (
            <button
              key={e.id}
              className={`diary-list-card ${e.id === activeId ? 'diary-list-card--active' : ''}`}
              onClick={() => selectEntry(e)}
            >
              <span className="diary-card-date" aria-hidden="true">
                <span>{monthOf(e.entry_date)}</span>
                <strong>{dayOf(e.entry_date)}</strong>
              </span>
              <span className="diary-card-main">
                <span className="diary-card-meta">
                  <span>{e.entry_date}</span>
                  <span className="diary-mood-tag">{e.mood}</span>
                </span>
                <span className="diary-card-title">{e.title}</span>
                <span className="diary-card-preview">{e.content || 'Empty entry...'}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="diary-memory-strip">
          <div className="diary-mem-head">
            <Brain size={13} /> Integrated Memory ({memories.length})
          </div>
          {memories.slice(0, 3).map((m) => (
            <div key={m.id} className="diary-mem-pill" title={m.content}>
              {m.content}
            </div>
          ))}
        </div>
      </aside>

      {/* Right Editorial Reading & Writing Canvas */}
      <main className="diary-canvas">
        <div className="diary-canvas-bar">
          <div className="row-gap">
            <Calendar size={14} className="muted-ic" />
            <input
              type="date"
              className="diary-date-input"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
            />
            <div className="diary-moods">
              {MOODS.map((m) => (
                <button
                  key={m}
                  className={`diary-mood-btn ${mood === m ? 'diary-mood-btn--active' : ''}`}
                  onClick={() => setMood(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="row-gap">
            {savedNotice && <span className="item-sub">{savedNotice}</span>}
            {content.trim() && (
              <button
                className="muse-pill-btn diary-bar-btn"
                onClick={() => onPromoteToMemory(content.trim().slice(0, 220))}
                title="Save key thought to permanent Memory Vault"
              >
                <Brain size={13} /> Save to Memory
              </button>
            )}
            <button
              className="muse-pill-btn muse-pill-btn--primary diary-bar-btn diary-save-btn"
              onClick={handleSave}
            >
              <Save size={13} /> Save Entry
            </button>
            {activeId && (
              <button className="icon-btn" onClick={() => handleDelete(activeId)} title="Delete entry">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="diary-editorial-wrap">
          <input
            className="diary-serif-title"
            placeholder="Title this reflection..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="diary-editorial-editor"
            placeholder={`Write quietly here, or let ${personaName} record today's thoughts, research, and memories...`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>
      </main>
    </div>
  );
};
