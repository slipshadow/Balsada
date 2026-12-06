import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import {
  Check,
  ClipboardCheck,
  Lightbulb,
  Newspaper,
  History,
  Target,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Globe,
  Heart,
  Headphones,
  Image as ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { AgentTask, ChatMessage, Persona } from '../types';

/** The tab banner's action button (Filter, Add idea, Add goal, New) fires this with the tab id. */
export const TAB_ACTION_EVENT = 'balsada:tab-action';

function useTabAction(tab: string, handler: () => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail === tab) ref.current();
    };
    window.addEventListener(TAB_ACTION_EVENT, on);
    return () => window.removeEventListener(TAB_ACTION_EVENT, on);
  }, [tab]);
}

type FaceRenderer = (personaId: string) => React.ReactNode;

export interface FeedItem {
  id: string;
  icon: string;
  title: string;
  body: string;
  time: string;
  liked?: boolean;
}

export interface IdeaItem {
  id: string;
  icon: string;
  title: string;
  body: string;
  section?: string;
}

export interface SpaceDoc {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  category: 'Spaces' | 'Documents' | 'Images' | 'Videos' | 'Podcasts';
  updatedAt: string;
  accent: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
}

/* 1. Search / Recents View (Screenshot 2) */
export const SearchRecentsView: React.FC<{
  personas: Persona[];
  activePersonaId: string;
  messages: ChatMessage[];
  onOpenChat: (personaId: string) => void;
  renderFace?: FaceRenderer;
}> = ({ personas, activePersonaId, messages, onOpenChat, renderFace }) => {
  const [q, setQ] = useState('');
  const [who, setWho] = useState<string>('all');
  const lastMsg = messages[messages.length - 1]?.content || 'Start a local conversation...';

  const threads = [
    {
      id: activePersonaId,
      title: 'Main chat',
      preview: lastMsg,
      time: 'just now',
    },
    ...personas
      .filter((p) => p.id !== activePersonaId)
      .map((p) => ({
        id: p.id,
        title: `${p.name} chat`,
        preview: p.tagline || `Local companion · ${p.tone} tone`,
        time: 'local',
      })),
  ].filter(
    (t) =>
      (who === 'all' || t.id === who) &&
      (!q.trim() ||
      t.title.toLowerCase().includes(q.toLowerCase()) ||
      t.preview.toLowerCase().includes(q.toLowerCase()))
  );

  return (
    <div className="muse-page muse-page--narrow">
      <div className="muse-search-top">
        <Search size={20} className="muted-ic" />
        <input
          className="muse-search-big"
          placeholder="Search your conversations, notes, goals, and ideas..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        {q && (
          <button className="s-clear" onClick={() => setQ('')} title="Clear search">
            <X size={16} />
          </button>
        )}
        <button className="s-go" onClick={() => setQ((v) => v.trim())}>
          Search
        </button>
      </div>
      <div className="search-filters" role="group" aria-label="Filter by companion">
        <span className="search-filters-label">Filter by companion:</span>
        <button
          className={`search-chip ${who === 'all' ? 'search-chip--on' : ''}`}
          aria-pressed={who === 'all'}
          onClick={() => setWho('all')}
        >
          All
        </button>
        {personas.map((p) => (
          <button
            key={p.id}
            className={`search-chip ${who === p.id ? 'search-chip--on' : ''}`}
            aria-pressed={who === p.id}
            onClick={() => setWho(p.id)}
          >
            {renderFace && <span className="search-chip-face">{renderFace(p.id)}</span>}
            {p.name}
          </button>
        ))}
      </div>
      <section className="g-panel s-recents">
      <header className="g-panel-head">
        <h2 className="g-panel-title">
          <History size={20} /> Recent Chats
        </h2>
      </header>
      <div className="recents-list">
        {threads.length === 0 && <div className="empty-state">Nothing matches that search yet.</div>}
        {threads.map((t, idx) => (
          <button
            key={t.id}
            className={`recent-row ${idx === 0 ? 'recent-row--highlight' : ''}`}
            onClick={() => onOpenChat(t.id)}
          >
            <span className="recent-circle">{renderFace?.(t.id) ?? <MessageCircle size={17} />}</span>
            <div className="recent-text">
              <div className="recent-title">{t.title}</div>
              <div className="recent-sub">
                <span className="truncate">{t.preview}</span>
              </div>
            </div>
            <span className="recent-time">{t.time}</span>
            <ChevronRight size={20} className="recent-chev" />
          </button>
        ))}
      </div>
      </section>
    </div>
  );
};

/* 2. Feed View (Screenshot 3) */
export const FeedView: React.FC<{
  items: FeedItem[];
  onToggleLike: (id: string) => void;
  onRefresh?: () => Promise<void> | void;
  onDoIt: (item: FeedItem) => void;
}> = ({ items, onToggleLike, onRefresh, onDoIt }) => {
  const [likedOnly, setLikedOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useTabAction('feed', () => setLikedOnly((v) => !v));
  const shown = likedOnly ? items.filter((i) => i.liked) : items;
  return (
    <div className="muse-page">
      <div className="muse-page-header">
        <h1>Feed</h1>
        <div className="row-gap">
          {onRefresh && (
            <button
              className="muse-pill-btn"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setRefreshing(false);
                }
              }}
              title="Discover fresh ideas based on what your companion learned about you"
            >
              <Sparkles size={14} /> {refreshing ? 'Discovering...' : 'Refresh Feed'}
            </button>
          )}
          <button
            className="circle-tool-btn"
            title={likedOnly ? 'Show all posts' : 'Show liked posts only'}
            onClick={() => setLikedOnly((v) => !v)}
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
      </div>
      {likedOnly && (
        <div className="feed-filter-note">
          <Heart size={14} fill="currentColor" />
          <span>Showing posts you liked</span>
          <button onClick={() => setLikedOnly(false)}>Show all</button>
        </div>
      )}
      <section className="g-panel">
      <header className="g-panel-head">
        <h2 className="g-panel-title">
          <Newspaper size={20} /> What&apos;s new from your companions
        </h2>
      </header>
      <div className="feed-list">
        {likedOnly && shown.length === 0 && (
          <div className="empty-state">No liked posts yet. Tap the heart on a post to keep it here.</div>
        )}
        {shown.map((item) => (
          <article key={item.id} className="feed-row">
            <div className="feed-emoji">{item.icon}</div>
            <div className="feed-content">
              <div className="feed-title-row">
                <div className="feed-title">{item.title}</div>
                <div className="feed-time">
                  <span>{item.time}</span>
                  <MoreHorizontal size={15} />
                </div>
              </div>
              <p className="feed-body">{item.body}</p>
              <div className="feed-actions">
                <button
                  className={`feed-action-btn feed-like-btn ${item.liked ? 'feed-action-btn--liked' : ''}`}
                  onClick={() => onToggleLike(item.id)}
                  aria-pressed={!!item.liked}
                  title={item.liked ? 'Unlike' : 'Like'}
                >
                  <Heart size={14} fill={item.liked ? 'currentColor' : 'none'} />
                </button>
                <button className="feed-action-btn feed-doit-btn" onClick={() => onDoIt(item)}>
                  <span>Let&apos;s do it</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      </section>
    </div>
  );
};

const MY_IDEAS_KEY = 'balsada.myIdeas';

/* 3. Ideas View (Screenshot 4) */
export const IdeasView: React.FC<{
  ideas: IdeaItem[];
  onRunIdea: (idea: IdeaItem) => void;
}> = ({ ideas, onRunIdea }) => {
  const [mine, setMine] = useState<IdeaItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(MY_IDEAS_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newNote, setNewNote] = useState('');
  useTabAction('ideas', () => setAdding(true));
  const saveMine = (next: IdeaItem[]) => {
    setMine(next);
    try {
      localStorage.setItem(MY_IDEAS_KEY, JSON.stringify(next));
    } catch {
      /* browser storage unavailable: the idea stays for this session */
    }
  };
  const mainIdeas = [...mine, ...ideas.filter((i) => !i.section)];
  const extraIdeas = ideas.filter((i) => i.section);

  return (
    <div className="muse-page">
      <div className="muse-page-header">
        <h1>Ideas</h1>
      </div>
      {adding && (
        <div className="goal-create-box idea-create-box">
          <input
            className="text-input"
            placeholder="Idea title..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            autoFocus
          />
          <input
            className="text-input"
            placeholder="A short note..."
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <div className="row-gap">
            <button
              className="muse-pill-btn muse-pill-btn--primary"
              onClick={() => {
                if (!newTitle.trim()) return;
                saveMine([{ id: `idea-${Date.now()}`, icon: '💡', title: newTitle.trim(), body: newNote.trim() }, ...mine]);
                setNewTitle('');
                setNewNote('');
                setAdding(false);
              }}
            >
              Add idea
            </button>
            <button className="muse-pill-btn" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <section className="g-panel">
      <header className="g-panel-head">
        <h2 className="g-panel-title">
          <Lightbulb size={20} /> Your saved ideas
        </h2>
      </header>
      <div className="ideas-list">
        {mainIdeas.map((idea) => (
          <button key={idea.id} className="idea-row" onClick={() => onRunIdea(idea)}>
            <span className="feed-emoji">{idea.icon}</span>
            <div className="feed-content">
              <div className="feed-title">{idea.title}</div>
              <p className="feed-body">{idea.body}</p>
            </div>
            <span className="idea-open" aria-hidden="true">
              <ChevronRight size={18} />
            </span>
          </button>
        ))}

        {extraIdeas.length > 0 && (
          <>
            <div className="ideas-subheading">Local Workflows & Personal</div>
            {extraIdeas.map((idea) => (
              <button key={idea.id} className="idea-row" onClick={() => onRunIdea(idea)}>
                <span className="feed-emoji">{idea.icon}</span>
                <div className="feed-content">
                  <div className="feed-title">{idea.title}</div>
                  <p className="feed-body">{idea.body}</p>
                </div>
                <span className="idea-open" aria-hidden="true">
                  <ChevronRight size={18} />
                </span>
              </button>
            ))}
          </>
        )}
      </div>
      </section>
    </div>
  );
};

/* 4. Goals View: goals with their steps and progress, tasks waiting for approval, and decided tasks stamped */
const STEP_LABEL: Record<string, string> = {
  done: 'Done',
  running: 'In progress',
  pending: 'Planned',
  awaiting_approval: 'Needs approval',
  cancelled: 'Cancelled',
};

export const GoalsView: React.FC<{
  tasks: AgentTask[];
  onCreateGoal: (title: string, desc: string) => void;
  onApproveTask: (id: string, ok: boolean) => void;
  onDeleteTask: (id: string) => void;
  renderFace?: FaceRenderer;
}> = ({ tasks, onCreateGoal, onApproveTask, onDeleteTask, renderFace }) => {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const addRef = useRef<HTMLInputElement>(null);
  useTabAction('goals', () => addRef.current?.focus());

  const waiting = tasks.filter((t) => t.approval_required && t.approval_status === 'pending');
  const decided = tasks.filter((t) => t.approval_required && t.approval_status && t.approval_status !== 'pending');
  const goals = tasks.filter((t) => !waiting.includes(t) && !decided.includes(t));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const desc = [due ? `Due ${due}` : '', notes.trim()].filter(Boolean).join(' · ');
    onCreateGoal(title.trim(), desc);
    setTitle('');
    setDue('');
    setNotes('');
  };

  return (
    <div className="muse-page goals-page">
      <div className="muse-page-header">
        <h1>Goals</h1>
      </div>

      <section className="g-panel">
        <header className="g-panel-head">
          <h2 className="g-panel-title">
            <Target size={20} /> <span className="g-panel-label">Your Goals</span>
          </h2>
          <span className="g-panel-count">{goals.length} tracked</span>
        </header>

        {tasks.length === 0 && (
          <div className="empty-state">
            No tracked goals yet. Add one below, or ask your companion in Chat to take on a background task.
          </div>
        )}

        {goals.map((t) => {
          const done = t.status === 'completed';
          const steps = t.steps || [];
          const doneSteps = steps.filter((st) => st.status === 'done').length;
          const pct = steps.length ? Math.round((doneSteps / steps.length) * 100) : done ? 100 : 0;
          const expanded = open[t.id] ?? false;
          return (
            <div key={t.id} className={`g-row g-row--goal ${done ? 'g-row--done' : ''}`}>
              <span className="g-ricon" aria-hidden="true">
                <Target size={22} />
              </span>
              <button
                className={`g-check ${done ? 'g-check--on' : ''}`}
                onClick={() => onApproveTask(t.id, !done)}
                title={done ? 'Completed' : 'Mark complete'}
              >
                {done && <Check size={14} />}
              </button>
              <div className="g-main">
                <div className="g-title">{t.title}</div>
                <div className="g-meta">
                  <span className="g-face">{renderFace?.(t.persona_id)}</span>
                  {steps.length ? `${doneSteps} of ${steps.length} tasks` : t.description || 'Tracking'}
                </div>
              </div>
              <div className="g-prog">
                <span className="g-bar">
                  <span style={{ width: `${pct}%` }} />
                </span>
                <span className="g-pct">{pct}%</span>
              </div>
              <span className={`g-pill ${done ? 'g-pill--done' : ''}`}>{done ? 'Done' : 'In Progress'}</span>
              <button
                className="g-chev"
                onClick={() => setOpen((o) => ({ ...o, [t.id]: !expanded }))}
                title={expanded ? 'Hide steps' : 'Show steps'}
                aria-expanded={expanded}
              >
                <ChevronRight size={18} />
              </button>
              <button className="g-del" onClick={() => onDeleteTask(t.id)} title="Remove goal">
                <X size={13} />
              </button>
              {expanded && steps.length > 0 && (
                <ul className="g-steps">
                  {steps.map((st, i) => (
                    <li key={i} className={`g-step g-step--${st.status}`}>
                      <span className="g-step-box">{st.status === 'done' && <Check size={11} />}</span>
                      <span className="g-step-title">{st.title}</span>
                      <span className="g-step-state">{STEP_LABEL[st.status] || st.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}

        {waiting.map((t) => (
          <div key={t.id} className="g-row g-row--approval">
            <span className="g-icon">
              <ClipboardCheck size={22} />
            </span>
            <div className="g-main">
              <div className="g-kicker">Approval needed</div>
              <div className="g-title">{t.title}</div>
              <div className="g-meta">
                {t.approval_payload?.filename
                  ? `Save ${t.approval_payload.filename} to your computer?`
                  : t.description || 'Your companion is waiting for a yes or no.'}
              </div>
            </div>
            <div className="g-actions">
              <button className="mini-ok" onClick={() => onApproveTask(t.id, true)}>
                <Check size={15} /> Approve
              </button>
              <button className="mini-no" onClick={() => onApproveTask(t.id, false)}>
                <X size={15} /> Decline
              </button>
            </div>
          </div>
        ))}

        {decided.map((t) => {
          const ok = t.approval_status === 'approved';
          return (
            <div key={t.id} className={`g-row g-row--resolved ${ok ? '' : 'g-row--declined'}`}>
              <span className="g-check g-check--on">{ok ? <Check size={14} /> : <X size={14} />}</span>
              <div className="g-main">
                <div className="g-title">{t.title}</div>
                <div className="g-meta">{ok ? 'Approved' : 'Declined'}{t.description || t.result_text ? ` · ${t.description || t.result_text}` : ''}</div>
              </div>
              <span className="g-stamp">{ok ? 'Resolved' : 'Declined'}</span>
              <button className="g-del" onClick={() => onDeleteTask(t.id)} title="Remove">
                <X size={13} />
              </button>
            </div>
          );
        })}
      </section>

      <form className="g-add" onSubmit={submit}>
        <span className="g-add-label">
          <Plus size={18} /> Add goal
        </span>
        <input
          ref={addRef}
          className="g-add-input"
          placeholder="Goal title (e.g., Write for 30 minutes)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="g-add-due"
          type="date"
          aria-label="Due date (optional)"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
        <textarea
          className="g-add-notes"
          placeholder="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <button type="submit" className="g-add-btn">
          Add
        </button>
      </form>
    </div>
  );
};

/* 5. Spaces View (Screenshots 6 & 7 — secondary sidebar + blue "+ Create a space" + editorial reader) */
export const SpacesView: React.FC<{
  spaces: SpaceDoc[];
  personaId?: string;
  personaName: string;
  voiceName?: string;
  onCreateSpace: (title: string, body: string) => void;
}> = ({ spaces, personaId, personaName, voiceName, onCreateSpace }) => {
  const [section, setSection] = useState<SpaceDoc['category']>('Spaces');
  const [search, setSearch] = useState('');
  const [picked, setOpenSpace] = useState<SpaceDoc | null>(null);
  const [closed, setClosed] = useState(false);
  const [computerDocs, setComputerDocs] = useState<SpaceDoc[]>([]);
  const [localMedia, setLocalMedia] = useState<SpaceDoc[]>([]);
  const [podcastBusy, setPodcastBusy] = useState(false);
  const [podcastErr, setPodcastErr] = useState('');
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgBusy, setImgBusy] = useState(false);
  const [imgErr, setImgErr] = useState('');
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!personaId || section !== 'Images') return;
    let cancelled = false;
    api
      .computerList(personaId)
      .then((res) => {
        if (cancelled) return;
        const imgFiles = (res.files || []).filter((f) => /\.(png|jpg|jpeg|webp|gif)$/i.test(f.name)).slice(0, 36);
        const docs: SpaceDoc[] = imgFiles.map((f) => ({
          id: `comp-img-${f.path}`,
          title: f.name,
          subtitle: `${personaName}'s Computer · ${f.folder || 'Images'} (${Math.round(f.size / 1024)} KB)`,
          body: `Generated or saved locally on ${personaName}'s Computer (${f.path}).`,
          category: 'Images',
          updatedAt: f.folder || 'Local',
          accent: 'linear-gradient(135deg, #2b211c, #171310)',
          mediaUrl: `http://127.0.0.1:8765/api/computer/media/${personaId}/${f.path}`,
          mediaType: 'image',
        }));
        setLocalMedia((prev) => [...prev.filter((x) => !x.id.startsWith('comp-img-')), ...docs]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [personaId, personaName, section]);

  useEffect(() => {
    if (!personaId || section !== 'Documents') return;
    let cancelled = false;
    api
      .computerList(personaId)
      .then(async (res) => {
        if (cancelled) return;
        const textFiles = (res.files || []).filter((f) => /\.(md|txt|json|py|csv|log)$/i.test(f.name)).slice(0, 24);
        const loaded = await Promise.all(
          textFiles.map(async (f) => {
            try {
              const r = await api.computerRead(personaId, f.path);
              return {
                id: `comp-doc-${f.path}`,
                title: f.name,
                subtitle: `${personaName}'s Computer · ${f.folder || 'Root'} (${f.size} B)`,
                body: r.ok ? r.content : '(Could not read file)',
                category: 'Documents' as const,
                updatedAt: f.folder || 'Local',
                accent: 'linear-gradient(135deg, #2b211c, #171310)',
              };
            } catch {
              return null;
            }
          })
        );
        if (!cancelled) setComputerDocs(loaded.filter(Boolean) as SpaceDoc[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [personaId, personaName, section]);
  const pickSection = (next: SpaceDoc['category']) => {
    setSection(next);
    setOpenSpace(null);
    setClosed(false);
  };
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');

  useTabAction('spaces', () => {
    setOpenSpace(null);
    setClosed(true);
    setCreating(true);
  });

  const renderReader = (openSpace: SpaceDoc) => (
      <div className="space-reader">
        <div className="notes-toolbar">
          <div className="notes-title-wrap">
            <FileText size={15} className="muted-ic" />
            <span className="notes-title-static">{openSpace.title}</span>
          </div>
          <div className="notes-right-tools">
            <button className="fmt-btn" onClick={() => { setOpenSpace(null); setClosed(true); }} title="Close Space">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="space-reader-body">
          <div
            className="space-hero-banner"
            style={{ background: openSpace.accent }}
          >
            <span>{openSpace.category} · Local Space</span>
          </div>
          <h1 className="space-editorial-h1">{openSpace.title}</h1>
          <p className="space-editorial-sub">{openSpace.subtitle}</p>
          {openSpace.mediaType === 'image' && openSpace.mediaUrl && (
            <img
              src={openSpace.mediaUrl}
              alt={openSpace.title}
              style={{ maxWidth: '100%', maxHeight: 440, borderRadius: 12, marginBottom: 16, objectFit: 'contain' }}
            />
          )}
          {openSpace.mediaType === 'video' && openSpace.mediaUrl && (
            <video
              src={openSpace.mediaUrl}
              controls
              style={{ width: '100%', maxHeight: 420, borderRadius: 12, marginBottom: 16, background: '#000' }}
            />
          )}
          {openSpace.mediaType === 'audio' && openSpace.mediaUrl && (
            <audio src={openSpace.mediaUrl} controls style={{ width: '100%', marginBottom: 16 }} />
          )}
          <div className="space-editorial-text">{openSpace.body}</div>
        </div>
      </div>
  );

  const handleMediaFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const url = URL.createObjectURL(file);
    const doc: SpaceDoc = {
      id: `media-${Date.now()}`,
      title: file.name,
      subtitle: `${isVideo ? 'Video' : 'Image'} · Local file (${Math.round(file.size / 1024)} KB)`,
      body: `Stored locally in this session for ${personaName}.`,
      category: isVideo ? 'Videos' : 'Images',
      updatedAt: 'just now',
      accent: 'linear-gradient(135deg, #2b211c, #171310)',
      mediaUrl: url,
      mediaType: isVideo ? 'video' : 'image',
    };
    setLocalMedia((prev) => [doc, ...prev]);
    setOpenSpace(doc);
    setCreating(false);
    setClosed(false);
    e.target.value = '';
  };

  const handleGenerateImage = async () => {
    const p = imgPrompt.trim();
    if (!p || !personaId) return;
    setImgBusy(true);
    setImgErr('');
    try {
      const res = await api.generateLocalImage(personaId, p);
      if (!res.ok || !res.url) throw new Error(res.error || 'Image generation failed');
      const doc: SpaceDoc = {
        id: `gen-img-${Date.now()}`,
        title: res.filename || 'Generated Image',
        subtitle: `Flux / Local Image Model (${res.backend || 'local'})`,
        body: p,
        category: 'Images',
        updatedAt: 'just now',
        accent: 'linear-gradient(135deg, #2b211c, #171310)',
        mediaUrl: res.url,
        mediaType: 'image',
      };
      setLocalMedia((prev) => [doc, ...prev]);
      setOpenSpace(doc);
      setImgPrompt('');
      setCreating(false);
      setClosed(false);
    } catch (err: any) {
      setImgErr(err?.message || 'Could not generate image');
    } finally {
      setImgBusy(false);
    }
  };

  const handleGeneratePodcast = async () => {
    const title = newTitle.trim() || `${personaName} Briefing`;
    const script = newBody.trim();
    if (!script) return;
    setPodcastBusy(true);
    setPodcastErr('');
    try {
      const res = await fetch('http://127.0.0.1:8765/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: script, voice_name: voiceName || '', rate: 1.0, pitch: 1.0 }),
      });
      if (!res.ok) throw new Error(`TTS failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const doc: SpaceDoc = {
        id: `pod-${Date.now()}`,
        title,
        subtitle: `Podcast · Kokoro Local Audio (${(voiceName || 'default').replace(/^kokoro:/, '')})`,
        body: script,
        category: 'Podcasts',
        updatedAt: 'just now',
        accent: 'linear-gradient(135deg, #312e81, #18181b)',
        mediaUrl: url,
        mediaType: 'audio',
      };
      setLocalMedia((prev) => [doc, ...prev]);
      setOpenSpace(doc);
      setNewTitle('');
      setNewBody('');
      setCreating(false);
      setClosed(false);
    } catch (err: any) {
      setPodcastErr(err?.message || 'Could not generate Kokoro audio');
    } finally {
      setPodcastBusy(false);
    }
  };

  const allItems =
    section === 'Documents'
      ? [...computerDocs, ...spaces]
      : section === 'Images' || section === 'Videos' || section === 'Podcasts'
      ? [...localMedia, ...spaces]
      : spaces;
  const filtered = allItems.filter(
    (s) =>
      (section === 'Spaces' || s.category === section) &&
      (!search.trim() || s.title.toLowerCase().includes(search.toLowerCase()))
  );

  const actionLabel =
    section === 'Documents'
      ? 'Create a document'
      : section === 'Images'
      ? 'Create an image'
      : section === 'Videos'
      ? 'Create a video'
      : section === 'Podcasts'
      ? 'Create a podcast'
      : 'Create a space';

  const placeholderForSection = (): SpaceDoc[] => {
    if (filtered.length > 0) return filtered;
    if (section === 'Documents') {
      return [
        {
          id: 'ph-doc',
          title: 'field-notes.md',
          subtitle: 'Text · Placeholder document',
          body: 'Sample local document preview. Click "+ Create a document" to add your own notes, drafts, or research docs.',
          category: 'Documents',
          updatedAt: 'Placeholder',
          accent: '#1a1a1d',
        },
      ];
    }
    if (section === 'Images') {
      return [
        {
          id: 'ph-img',
          title: 'Sample Gallery Image',
          subtitle: 'Image · Placeholder',
          body: 'Drop or generate local images here — they stay 100% private on your desktop.',
          category: 'Images',
          updatedAt: 'Placeholder',
          accent: 'radial-gradient(circle at 30% 30%, #3b2f2f, #18181b)',
        },
      ];
    }
    if (section === 'Videos') {
      return [
        {
          id: 'ph-vid',
          title: 'Sample Video Clip',
          subtitle: 'Video · Placeholder',
          body: 'Add local MP4/WebM clips here to organize reference footage and companion clips.',
          category: 'Videos',
          updatedAt: 'Placeholder',
          accent: 'radial-gradient(circle at 30% 30%, #1e293b, #0f172a)',
        },
      ];
    }
    if (section === 'Podcasts') {
      return [
        {
          id: 'ph-pod',
          title: 'Daily Voice Briefing',
          subtitle: 'Podcast · Kokoro Local Audio',
          body: 'Turn any notes or research into a local Kokoro spoken audio episode.',
          category: 'Podcasts',
          updatedAt: 'Placeholder',
          accent: 'radial-gradient(circle at 30% 30%, #312e81, #18181b)',
        },
      ];
    }
    return [];
  };

  const displayItems = placeholderForSection();
  // Mockups open the library on a document: show the first item unless the reader was closed
  const openSpace = picked ?? (!closed && !creating ? displayItems[0] ?? null : null);

  return (
    <div className="spaces-shell">
      <aside className="spaces-subnav">
        <div className="spaces-search-pill">
          <Search size={14} className="muted-ic" />
          <input
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="subnav-label">Files</div>
        <button
          className={`subnav-item ${section === 'Spaces' ? 'subnav-item--active' : ''}`}
          onClick={() => pickSection('Spaces')}
        >
          <Globe size={15} /> Spaces
        </button>
        <button
          className={`subnav-item ${section === 'Documents' ? 'subnav-item--active' : ''}`}
          onClick={() => pickSection('Documents')}
        >
          <FileText size={15} /> Documents
        </button>

        <div className="subnav-label">Media</div>
        <button
          className={`subnav-item ${section === 'Images' ? 'subnav-item--active' : ''}`}
          onClick={() => pickSection('Images')}
        >
          <ImageIcon size={15} /> Images
        </button>
        <button
          className={`subnav-item ${section === 'Videos' ? 'subnav-item--active' : ''}`}
          onClick={() => pickSection('Videos')}
        >
          <Video size={15} /> Videos
        </button>
        <button
          className={`subnav-item ${section === 'Podcasts' ? 'subnav-item--active' : ''}`}
          onClick={() => pickSection('Podcasts')}
        >
          <Headphones size={15} /> Podcasts
        </button>

        <div className="subnav-footer">
          <Folder size={15} /> System files
        </div>
      </aside>

      <div className="spaces-main">
        <input
          ref={mediaInputRef}
          type="file"
          accept={section === 'Videos' ? 'video/mp4,video/webm,video/quicktime' : 'image/*'}
          style={{ display: 'none' }}
          onChange={handleMediaFile}
        />
        {openSpace ? (
          <div className="spaces-split">
            <div className="spaces-doclist">
              <div className="spaces-doclist-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>{section} ({displayItems.length})</span>
                <button
                  className="fmt-btn"
                  title={actionLabel}
                  onClick={() => {
                    if (section === 'Images' || section === 'Videos') {
                      mediaInputRef.current?.click();
                    } else {
                      setOpenSpace(null);
                      setClosed(true);
                      setCreating(true);
                    }
                  }}
                >
                  <Plus size={14} />
                </button>
              </div>
              {displayItems.map((sp) => (
                <button
                  key={sp.id}
                  className={`doc-line ${sp.id === openSpace.id ? 'doc-line--active' : ''}`}
                  onClick={() => setOpenSpace(sp)}
                >
                  <FileText size={18} />
                  <span className="doc-line-text">
                    <span className="doc-line-title">{sp.title}</span>
                    <span className="doc-line-sub">{sp.subtitle}</span>
                  </span>
                  <span className="doc-line-date">{sp.updatedAt}</span>
                </button>
              ))}
            </div>
            {renderReader(openSpace)}
          </div>
        ) : (
          <>
        <div className="spaces-header">
          <h1>{section}</h1>
          <div className="row-gap">
            {(section === 'Spaces' || section === 'Documents') && (
              <button className="muse-pill-btn">Select</button>
            )}
            <button
              className="muse-blue-btn"
              onClick={() => {
                if (section === 'Videos') {
                  mediaInputRef.current?.click();
                } else {
                  setCreating((v) => !v);
                }
              }}
            >
              <Plus size={15} /> {actionLabel}
            </button>
          </div>
        </div>

        {creating && section === 'Images' && (
          <div className="goal-create-box">
            <input
              className="text-input"
              placeholder="Describe an image to generate locally with Flux (Forge / ComfyUI)..."
              value={imgPrompt}
              onChange={(e) => setImgPrompt(e.target.value)}
            />
            {imgErr && <div style={{ fontSize: 12, color: '#f87171' }}>{imgErr}</div>}
            <div className="row-gap">
              <button className="muse-blue-btn" disabled={imgBusy || !imgPrompt.trim()} onClick={handleGenerateImage}>
                {imgBusy ? 'Generating with Flux...' : 'Generate with Flux'}
              </button>
              <button className="muse-pill-btn" onClick={() => mediaInputRef.current?.click()}>
                Upload Local Image
              </button>
              <button className="muse-pill-btn" onClick={() => setCreating(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {creating && section !== 'Images' && (
          <div className="goal-create-box">
            <input
              className="text-input"
              placeholder={`Title for new ${section.slice(0, -1).toLowerCase()}...`}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <textarea
              className="textarea-input"
              rows={3}
              placeholder={
                section === 'Podcasts'
                  ? `Paste or write a script for ${personaName} to read with Kokoro neural voice...`
                  : 'Write or paste content...'
              }
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
            />
            {podcastErr && <div style={{ fontSize: 12, color: '#f87171' }}>{podcastErr}</div>}
            <div className="row-gap">
              {section === 'Podcasts' ? (
                <button
                  className="muse-blue-btn"
                  disabled={podcastBusy || !newBody.trim()}
                  onClick={handleGeneratePodcast}
                >
                  {podcastBusy ? 'Generating Kokoro Audio...' : 'Generate Kokoro Audio'}
                </button>
              ) : (
                <button
                  className="muse-blue-btn"
                  onClick={() => {
                    if (!newTitle.trim()) return;
                    onCreateSpace(newTitle.trim(), newBody.trim() || `Created locally in ${section}.`);
                    setNewTitle('');
                    setNewBody('');
                    setCreating(false);
                  }}
                >
                  Save
                </button>
              )}
              <button className="muse-pill-btn" onClick={() => setCreating(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="muse-section-label">Recent</div>

        {section === 'Documents' ? (
          <div className="docs-grid">
            {displayItems.map((sp) => (
              <button key={sp.id} className="doc-card" onClick={() => setOpenSpace(sp)}>
                <div className="doc-card-preview">
                  <div className="doc-preview-title">{sp.title}</div>
                  <div className="doc-preview-lines">{sp.body}</div>
                </div>
                <div className="doc-card-footer">
                  <span className="doc-icon-box">
                    <FileText size={14} />
                  </span>
                  <div className="doc-foot-text">
                    <div className="space-card-title truncate">{sp.title}</div>
                    <div className="space-card-sub">Text · {sp.updatedAt}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : section === 'Images' || section === 'Videos' ? (
          <div className="media-square-grid">
            {displayItems.map((sp) => (
              <button key={sp.id} className="media-square-card" onClick={() => setOpenSpace(sp)}>
                <div className="media-square-thumb" style={{ background: sp.accent }}>
                  {section === 'Videos' ? <Video size={26} /> : <ImageIcon size={26} />}
                  <span className="media-square-caption">{sp.title}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="spaces-grid">
            {displayItems.map((sp) => (
              <button key={sp.id} className="space-card" onClick={() => setOpenSpace(sp)}>
                <div className="space-card-thumb" style={{ background: sp.accent }}>
                  <div className="space-card-preview">{sp.title}</div>
                </div>
                <div className="space-card-meta">
                  <div className="space-card-title">{sp.title}</div>
                  <div className="space-card-sub">
                    {personaName} · {sp.category} · {sp.updatedAt}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
};
